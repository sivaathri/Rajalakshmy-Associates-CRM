const zlib = require('zlib');
const { query, pool } = require('../config/db');
const { getNextSequentialId, getNextDatabaseId, getNextCustomerId, clean10Digits, withIdLock } = require('../utils/idGenerator');
const { validateDocumentPayload } = require('../utils/uploadValidation');

const DOC_META_SELECT = `id, customerId, databaseId, category, name, docTitle, size, mimeType, compression, uploadDate, url, createdAt, (fileData IS NOT NULL AND OCTET_LENGTH(fileData) > 0) AS hasFile`;

const normalizeDocMeta = (d) => {
  if (!d) return d;
  const hasFile = Boolean(Number(d.hasFile));
  const targetOwner = d.customerId || d.databaseId;
  return {
    id: d.id,
    customerId: d.customerId,
    databaseId: d.databaseId || null,
    category: d.category,
    name: d.name,
    docTitle: d.docTitle,
    size: d.size,
    mimeType: d.mimeType || '',
    compression: d.compression || '',
    isCompressed: d.compression === 'gzip',
    uploadDate: d.uploadDate,
    hasFile,
    url: hasFile && targetOwner
      ? `/api/customers/${encodeURIComponent(targetOwner)}/documents/${encodeURIComponent(d.id)}/file`
      : (d.url || ''),
    createdAt: d.createdAt
  };
};

const formatFileSizeLabel = (bytes) => {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(num / 102.4) / 10)} KB`;
};

const extractBinaryFromDoc = (doc = {}, uploadedFile = null) => {
  if (uploadedFile && Buffer.isBuffer(uploadedFile.buffer)) {
    const check = validateDocumentPayload({
      buffer: uploadedFile.buffer,
      mimeType: uploadedFile.mimetype || doc.mimeType || '',
      fileName: uploadedFile.originalname || doc.name || ''
    });
    if (!check.ok) {
      const err = new Error(check.message);
      err.status = 400;
      throw err;
    }
    return {
      buffer: uploadedFile.buffer,
      mimeType: check.mimeType,
      sizeBytes: uploadedFile.size || uploadedFile.buffer.length,
      originalName: uploadedFile.originalname || null
    };
  }

  const rawPayload = (typeof doc.fileData === 'string' && doc.fileData.trim())
    ? doc.fileData.trim()
    : (typeof doc.url === 'string' && doc.url.trim().startsWith('data:') ? doc.url.trim() : '');

  if (rawPayload) {
    const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(rawPayload);
    const mimeType = doc.mimeType || (dataUrlMatch ? dataUrlMatch[1] : 'application/octet-stream');
    const base64Body = dataUrlMatch ? dataUrlMatch[2] : rawPayload;
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length > 0) {
      const check = validateDocumentPayload({
        buffer,
        mimeType,
        fileName: doc.name || ''
      });
      if (!check.ok) {
        const err = new Error(check.message);
        err.status = 400;
        throw err;
      }
      return {
        buffer,
        mimeType: check.mimeType,
        sizeBytes: buffer.length,
        originalName: null
      };
    }
  }

  return {
    buffer: null,
    mimeType: doc.mimeType || null,
    sizeBytes: null,
    originalName: null
  };
};

const customerModel = {
  async getAll(userId, userRole, userName) {
    let customers;
    let newDbRecords = [];
    let oldDbRecords = [];

    const roleLower = String(userRole || '').toLowerCase().trim();
    const isStaff = userId && !['admin', 'ops', 'operations', 'manager'].includes(roleLower);
    if (isStaff) {
      if (userRole === 'RM') {
        customers = await query(
          `SELECT * FROM customers 
           WHERE assignedTo = ? OR ((assignedTo IS NULL OR assignedTo = '' OR assignedTo = ?) AND (callingStatus = 'Pending' OR callingStatus IS NULL)) OR callingStatus IN ('Not Attend', 'No Need') 
           ORDER BY createdAt DESC`,
          [userId, userId]
        );
        newDbRecords = await query(`SELECT * FROM new_database ORDER BY createdAt DESC`).catch(() => []);
        oldDbRecords = await query(`SELECT * FROM old_database ORDER BY createdAt DESC`).catch(() => []);
      } else if (userRole === 'Sales Manager') {
        customers = await query(
          `SELECT * FROM customers 
           WHERE submittedBy = ? OR assignedTo = ? OR (referenceFrom IS NOT NULL AND referenceFrom LIKE ?) 
           ORDER BY createdAt DESC`,
          [userId, userId, `%${userName || userId}%`]
        );
        newDbRecords = await query(`SELECT * FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC`, [userId]).catch(() => []);
        oldDbRecords = await query(`SELECT * FROM old_database WHERE submittedBy = ? OR assignedTo = ? ORDER BY createdAt DESC`, [userId, userId]).catch(() => []);
      } else {
        customers = await query(
          `SELECT * FROM customers WHERE submittedBy = ? OR assignedTo = ? ORDER BY createdAt DESC`,
          [userId, userId]
        );
        newDbRecords = await query(`SELECT * FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC`, [userId]).catch(() => []);
        oldDbRecords = await query(`SELECT * FROM old_database WHERE submittedBy = ? OR assignedTo = ? ORDER BY createdAt DESC`, [userId, userId]).catch(() => []);
      }
    } else {
      customers = await query(`SELECT * FROM customers ORDER BY createdAt DESC`);
      newDbRecords = await query(`SELECT * FROM new_database ORDER BY createdAt DESC`).catch(() => []);
      oldDbRecords = await query(`SELECT * FROM old_database ORDER BY createdAt DESC`).catch(() => []);
    }

    const [documents, services, recentCalls, recentLeads] = await Promise.all([
      query(`SELECT ${DOC_META_SELECT} FROM customer_documents ORDER BY createdAt ASC`).catch(() => []),
      query(`SELECT * FROM customer_services ORDER BY createdAt ASC`).catch(() => []),
      query(`SELECT * FROM calls ORDER BY createdAt DESC, calledAt DESC`).catch(() => []),
      query(`SELECT * FROM assign_leads ORDER BY createdAt DESC`).catch(() => [])
    ]);

    const docMap = {};
    for (const rawDoc of documents) {
      const d = normalizeDocMeta(rawDoc);
      const keys = [d.customerId, d.databaseId].filter(Boolean);
      keys.forEach(k => {
        if (!docMap[k]) docMap[k] = [];
        if (!docMap[k].some(x => x.id === d.id)) docMap[k].push(d);
      });
    }

    const srvMap = {};
    for (const s of services) {
      const keys = [s.customerId, s.databaseId].filter(Boolean);
      keys.forEach(k => {
        if (!srvMap[k]) srvMap[k] = [];
        if (!srvMap[k].some(x => x.id === s.id)) srvMap[k].push(s);
      });
    }

    // Build latest telecalling state map and full caller-history sets by databaseId, customerId, and 10-digit mobile
    const latestCallByKey = new Map();
    const callerIdsByKey = new Map();
    const addCallerKey = (key, callerId) => {
      if (!key || !callerId) return;
      if (!callerIdsByKey.has(key)) callerIdsByKey.set(key, new Set());
      callerIdsByKey.get(key).add(callerId);
    };
    const getCallerIdsFor = (keys) => {
      const merged = new Set();
      for (const k of keys) {
        if (!k) continue;
        const s = callerIdsByKey.get(k);
        if (s) s.forEach(id => merged.add(id));
      }
      return Array.from(merged);
    };
    for (const call of recentCalls) {
      const mob10 = clean10Digits(call.mobile);
      if (call.databaseId && !latestCallByKey.has(call.databaseId)) {
        latestCallByKey.set(call.databaseId, call);
      }
      if (call.customerId && !latestCallByKey.has(call.customerId)) {
        latestCallByKey.set(call.customerId, call);
      }
      if (mob10 && !latestCallByKey.has(`MOB:${mob10}`)) {
        latestCallByKey.set(`MOB:${mob10}`, call);
      }
      if (call.callerId) {
        addCallerKey(call.databaseId, call.callerId);
        addCallerKey(call.customerId, call.callerId);
        if (mob10) addCallerKey(`MOB:${mob10}`, call.callerId);
      }
    }

    const leadByKey = new Map();
    for (const lead of recentLeads) {
      const mob10 = clean10Digits(lead.mobile);
      if (lead.databaseId && !leadByKey.has(lead.databaseId)) leadByKey.set(lead.databaseId, lead);
      if (lead.customerId && !leadByKey.has(lead.customerId)) leadByKey.set(lead.customerId, lead);
      if (mob10 && !leadByKey.has(`MOB:${mob10}`)) leadByKey.set(`MOB:${mob10}`, lead);
    }

    // Index official customers (logged-in / registered customers)
    const recordMap = new Map();
    const customerByDbId = new Map();
    const customerByMob = new Map();

    for (const c of customers) {
      const isOff = Boolean(c.isCustomer) && String(c.customerId || c.id || '').startsWith('RA-CUST-');
      const mob10 = clean10Digits(c.mobile);
      const dbId = c.databaseId || (!String(c.id || '').startsWith('RA-CUST-') ? c.id : null);
      const lastCall = latestCallByKey.get(c.id) || (dbId ? latestCallByKey.get(dbId) : null) || (mob10 ? latestCallByKey.get(`MOB:${mob10}`) : null);
      const isOpenShared = c.callingStatus === 'Not Attend' || c.callingStatus === 'No Need';
      const normalized = {
        ...c,
        databaseId: dbId,
        customerId: isOff ? (c.customerId || c.id) : null,
        isCustomer: isOff,
        lastActionedBy: c.lastActionedBy || lastCall?.callerId || '',
        lastActionedByName: c.lastActionedByName || lastCall?.callerName || '',
        actionedBy: c.actionedBy || (isOpenShared ? '' : (lastCall?.callerId || '')),
        actionedByName: c.actionedByName || (isOpenShared ? '' : (lastCall?.callerName || '')),
        actedByIds: getCallerIdsFor([c.id, dbId, mob10 ? `MOB:${mob10}` : null]),
        documents: docMap[c.id] || (c.databaseId ? docMap[c.databaseId] : []) || [],
        services: srvMap[c.id] || (c.databaseId ? srvMap[c.databaseId] : []) || []
      };
      recordMap.set(c.id, normalized);
      if (normalized.databaseId) customerByDbId.set(normalized.databaseId, normalized);
      if (mob10) customerByMob.set(mob10, normalized);
    }

    // Include new_database records (database contacts, or enrich mapped official customer)
    for (const n of newDbRecords) {
      const mob10 = clean10Digits(n.mobile);
      const mappedCust = customerByDbId.get(n.id) || (mob10 ? customerByMob.get(mob10) : null);

      if (mappedCust) {
        mappedCust.databaseId = mappedCust.databaseId || n.id;
        mappedCust.databaseType = mappedCust.databaseType || 'new';
        mappedCust.location = mappedCust.location || n.location || '';
        mappedCust.submittedBy = n.submittedBy || mappedCust.submittedBy;
        mappedCust.submittedByName = n.submittedByName || mappedCust.submittedByName;
        continue;
      }

      if (!recordMap.has(n.id)) {
        const lastCall = latestCallByKey.get(n.id) || (mob10 ? latestCallByKey.get(`MOB:${mob10}`) : null);
        const linkedLead = leadByKey.get(n.id) || (mob10 ? leadByKey.get(`MOB:${mob10}`) : null);
        const lastOutcome = lastCall?.outcome || '';
        const isOpenShared = lastOutcome === 'Not Attend' || lastOutcome === 'No Need';

        // RM scope filter on new_database records when calling
        if (isStaff && userRole === 'RM') {
          const isLeadParticipant = Boolean(
            linkedLead && (
              linkedLead.assignedToId === userId ||
              linkedLead.docCollectionAssigneeId === userId ||
              linkedLead.assignedById === userId ||
              linkedLead.originalRmId === userId
            )
          );
          const isAssignedToOther = linkedLead?.assignedToId && linkedLead.assignedToId !== userId && !isLeadParticipant && !isOpenShared;
          const isClaimedByOther = !isLeadParticipant && lastCall && !isOpenShared && lastCall.callerId && lastCall.callerId !== userId;
          if (isAssignedToOther || isClaimedByOther) {
            continue;
          }
        }

        recordMap.set(n.id, {
          ...n,
          databaseId: n.id,
          customerId: null,
          databaseType: 'new',
          isCustomer: false,
          callingStatus: lastOutcome || 'Pending',
          lastCallDate: lastCall?.calledAt ? String(lastCall.calledAt).slice(0, 10) : '',
          reminderDate: lastCall?.reminderDate || '',
          reminderRemark: lastCall?.reminderRemark || '',
          assignedTo: isOpenShared ? '' : (linkedLead?.assignedToId || lastCall?.callerId || ''),
          assignedName: isOpenShared ? '' : (linkedLead?.assignedToName || lastCall?.callerName || ''),
          actionedBy: isOpenShared ? '' : (linkedLead?.actionedBy || lastCall?.callerId || ''),
          lastActionedBy: lastCall?.callerId || '',
          actedByIds: getCallerIdsFor([n.id, mob10 ? `MOB:${mob10}` : null]),
          status: (lastOutcome === 'OK' || lastOutcome === 'Field Visit' || linkedLead) ? 'Lead' : '',
          documents: docMap[n.id] || [],
          services: srvMap[n.id] || []
        });
      }
    }

    // Include old_database records
    for (const o of oldDbRecords) {
      const mob10 = clean10Digits(o.mobile);
      const mappedCust = customerByDbId.get(o.id) || (o.customerId ? recordMap.get(o.customerId) : null) || (mob10 ? customerByMob.get(mob10) : null);

      if (mappedCust) {
        mappedCust.databaseId = mappedCust.databaseId || o.id;
        mappedCust.submittedBy = o.submittedBy || mappedCust.submittedBy;
        mappedCust.submittedByName = o.submittedByName || mappedCust.submittedByName;
        continue;
      }

      if (!recordMap.has(o.id)) {
        const isOpenShared = o.callingStatus === 'Not Attend' || o.callingStatus === 'No Need';
        if (isStaff && userRole === 'RM') {
          const isFresh = (o.callingStatus === 'Pending' || !o.callingStatus) && (!o.assignedTo || o.assignedTo === userId);
          const isMine = o.assignedTo === userId || o.submittedBy === userId;
          if (!isFresh && !isMine && !isOpenShared) {
            continue;
          }
        }

        const lastCall = latestCallByKey.get(o.id) || (o.customerId ? latestCallByKey.get(o.customerId) : null) || (mob10 ? latestCallByKey.get(`MOB:${mob10}`) : null);
        const isOff = Boolean(o.isCustomer) && String(o.customerId || '').startsWith('RA-CUST-');
        recordMap.set(o.id, {
          ...o,
          databaseId: o.id,
          customerId: isOff ? o.customerId : null,
          databaseType: 'old',
          isCustomer: isOff,
          lastActionedBy: o.lastActionedBy || lastCall?.callerId || '',
          lastActionedByName: o.lastActionedByName || lastCall?.callerName || '',
          actionedBy: o.actionedBy || (isOpenShared ? '' : (lastCall?.callerId || '')),
          actionedByName: o.actionedByName || (isOpenShared ? '' : (lastCall?.callerName || '')),
          actedByIds: getCallerIdsFor([o.id, o.customerId, mob10 ? `MOB:${mob10}` : null]),
          documents: docMap[o.id] || (o.customerId ? docMap[o.customerId] : []) || [],
          services: srvMap[o.id] || (o.customerId ? srvMap[o.customerId] : []) || []
        });
      }
    }

    return Array.from(recordMap.values());
  },

  async getById(id) {
    let rows = await query(`SELECT * FROM customers WHERE id = ? OR customerId = ? OR databaseId = ? LIMIT 1`, [id, id, id]);
    if (!rows || rows.length === 0) {
      rows = await query(`SELECT * FROM new_database WHERE id = ? LIMIT 1`, [id]);
    }
    if (!rows || rows.length === 0) {
      rows = await query(`SELECT * FROM old_database WHERE id = ? OR customerId = ? LIMIT 1`, [id, id]);
    }
    if (!rows || !rows[0]) return null;
    const c = rows[0];
    const isOff = Boolean(c.isCustomer) && String(c.customerId || '').startsWith('RA-CUST-');
    const databaseId = c.databaseId || (!String(c.id || '').startsWith('RA-CUST-') ? c.id : null);
    const documents = await query(
      `SELECT ${DOC_META_SELECT} FROM customer_documents WHERE customerId = ? OR databaseId = ?`,
      [c.id, databaseId || c.id]
    ).catch(() => []);
    const services = await query(`SELECT * FROM customer_services WHERE customerId = ? OR databaseId = ?`, [c.id, databaseId || c.id]).catch(() => []);
    return {
      ...c,
      databaseId,
      customerId: isOff ? (c.customerId || c.id) : null,
      isCustomer: isOff,
      documents: (documents || []).map(normalizeDocMeta),
      services: services || []
    };
  },

  async getNextCustomerId() {
    return getNextCustomerId();
  },

  async getNextDatabaseId() {
    return getNextDatabaseId();
  },

  /**
   * Finds existing databaseId (in new_database / old_database) by id or mobile, or creates one in new_database.
   */
  async ensureDatabaseRecord(data = {}) {
    const candidateId = data.databaseId || data.sourceCustomerId || (!String(data.id || '').startsWith('RA-CUST-') ? data.id : null);
    const mob10 = clean10Digits(data.mobile);

    if (candidateId) {
      const nRows = await query(`SELECT * FROM new_database WHERE id = ? LIMIT 1`, [candidateId]).catch(() => []);
      if (nRows[0]) return { databaseId: nRows[0].id, databaseType: 'new', record: nRows[0], createdNew: false };

      const oRows = await query(`SELECT * FROM old_database WHERE id = ? LIMIT 1`, [candidateId]).catch(() => []);
      if (oRows[0]) return { databaseId: oRows[0].id, databaseType: 'old', record: oRows[0], createdNew: false };
    }

    if (mob10 && mob10.length === 10) {
      const nAll = await query(`SELECT * FROM new_database`).catch(() => []);
      const nMatch = nAll.find(r => clean10Digits(r.mobile) === mob10);
      if (nMatch) return { databaseId: nMatch.id, databaseType: 'new', record: nMatch, createdNew: false };

      const oAll = await query(`SELECT * FROM old_database`).catch(() => []);
      const oMatch = oAll.find(r => clean10Digits(r.mobile) === mob10);
      if (oMatch) return { databaseId: oMatch.id, databaseType: 'old', record: oMatch, createdNew: false };
    }

    // Create a sequential DB-X record in old_database or new_database
    const dbId = await getNextDatabaseId();
    const targetDbType = data.databaseType === 'old' ? 'old' : 'new';
    const custType = data.customerType === 'unknown' ? 'unknown' : 'known';
    const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';
    const now = new Date();
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const istToday = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
    const dateStr = data.submissionDate || istToday;
    const timeStr = data.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    if (targetDbType === 'old') {
      await query(
        `INSERT INTO old_database (
          id, customerId, isCustomer, name, mobile, mobile10, business,
          city, state, address, customerType, contactType, databaseType, source, referenceFrom,
          location, submittedBy, submittedByName, submissionDate, submissionTime
        ) VALUES (?, NULL, FALSE, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'old', ?, ?, ?, ?, ?, ?, ?)`,
        [
          dbId,
          data.name || data.customerName || 'Customer',
          data.mobile || '',
          clean10Digits(data.mobile) || null,
          data.business || null,
          data.city || data.location || null,
          data.state || 'Tamil Nadu',
          data.address || null,
          custType,
          contactTypeLabel,
          data.source || 'Bank Login',
          data.referenceFrom || null,
          data.location || data.city || null,
          data.submittedBy || data.createdBy || 'admin',
          data.submittedByName || data.createdByName || 'Admin',
          dateStr,
          timeStr
        ]
      );
      const created = await query(`SELECT * FROM old_database WHERE id = ? LIMIT 1`, [dbId]);
      return { databaseId: dbId, databaseType: 'old', record: created[0], createdNew: true };
    }

    await query(
      `INSERT INTO new_database (
        id, name, mobile, mobile10, business, customerType, contactType,
        source, referenceFrom, location,
        submittedBy, submittedByName, submissionDate, submissionTime
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        dbId,
        data.name || data.customerName || 'Customer',
        data.mobile || '',
        clean10Digits(data.mobile) || null,
        data.business || null,
        custType,
        contactTypeLabel,
        data.source || 'Bank Login',
        data.referenceFrom || null,
        data.location || data.city || null,
        data.submittedBy || data.createdBy || 'admin',
        data.submittedByName || data.createdByName || 'Admin',
        dateStr,
        timeStr
      ]
    );
    const created = await query(`SELECT * FROM new_database WHERE id = ? LIMIT 1`, [dbId]);
    return { databaseId: dbId, databaseType: 'new', record: created[0], createdNew: true };
  },

  /**
   * Generates official RA-CUST-X customerId ONLY when converting/logging in (Bank Login or Customer registration),
   * and maps it to databaseId across customers, calls, leads, old_database, docs, and services.
   */
  async mapCustomerWithDatabase(data = {}) {
    const { databaseId, databaseType, record: dbRec, createdNew } = await this.ensureDatabaseRecord(data);
    const mob10 = clean10Digits(data.mobile || dbRec?.mobile);

    // 1. Check if official customer already exists for this databaseId, customerId (only if same mobile), or mobile
    let existingCust = null;
    if (data.customerId && String(data.customerId).startsWith('RA-CUST-')) {
      const r = await query(`SELECT * FROM customers WHERE id = ? OR customerId = ? LIMIT 1`, [data.customerId, data.customerId]);
      if (r[0]) {
        const recMob10 = clean10Digits(r[0].mobile10 || r[0].mobile);
        if (!mob10 || !recMob10 || recMob10 === mob10) {
          existingCust = r[0];
        }
      }
    }
    if (!existingCust && databaseId) {
      const r = await query(`SELECT * FROM customers WHERE databaseId = ? LIMIT 1`, [databaseId]);
      if (r[0]) {
        const recMob10 = clean10Digits(r[0].mobile10 || r[0].mobile);
        if (!mob10 || !recMob10 || recMob10 === mob10) {
          existingCust = r[0];
        }
      }
    }
    if (!existingCust && mob10 && mob10.length === 10) {
      const r = await query(`SELECT * FROM customers WHERE mobile10 = ? LIMIT 1`, [mob10]);
      if (r[0]) {
        existingCust = r[0];
      } else {
        const allCust = await query(`SELECT * FROM customers`);
        existingCust = allCust.find(c => clean10Digits(c.mobile) === mob10) || null;
      }
    }

    let officialCustomerId = existingCust?.customerId || existingCust?.id;
    if (!officialCustomerId || !String(officialCustomerId).startsWith('RA-CUST-')) {
      officialCustomerId = await getNextCustomerId();
    } else if (mob10 && mob10.length === 10) {
      // Safety check: never share an existing RA-CUST-X owned by a different mobile number
      const conflictRows = await query(
        `SELECT id, mobile, mobile10 FROM customers WHERE (id = ? OR customerId = ?) AND mobile10 IS NOT NULL AND mobile10 != '' AND mobile10 != ? LIMIT 1`,
        [officialCustomerId, officialCustomerId, mob10]
      ).catch(() => []);
      if (conflictRows.length > 0) {
        officialCustomerId = await getNextCustomerId();
      }
    }

    const resolvedName = data.customerName || data.name || dbRec?.name || 'Customer';
    const resolvedMobile = data.mobile || dbRec?.mobile || '';
    const resolvedBusiness = data.business || dbRec?.business || 'General Business';
    const resolvedCity = data.city || dbRec?.city || dbRec?.location || null;
    // Preserve who originally added the number in the database rather than overwriting with Bank Login creator
    const resolvedSubmittedBy = createdNew
      ? (dbRec?.submittedBy || existingCust?.submittedBy || data.submittedBy || null)
      : (dbRec?.submittedBy || existingCust?.submittedBy || null);
    const resolvedSubmittedByName = createdNew
      ? (dbRec?.submittedByName || existingCust?.submittedByName || data.submittedByName || null)
      : (dbRec?.submittedByName || existingCust?.submittedByName || null);

    await query(
      `INSERT INTO customers (
        id, customerId, databaseId, isCustomer, name, mobile, mobile10, altMobile, dob, panNumber,
        business, city, state, address, customerType, databaseType, source,
        assignedTo, assignedName, callingStatus, lastCallDate, nextCallDate, remarks,
        submittedBy, submittedByName, referenceFrom
      ) VALUES (?, ?, ?, TRUE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'known', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        customerId = VALUES(customerId),
        databaseId = COALESCE(databaseId, VALUES(databaseId)),
        isCustomer = TRUE,
        mobile10 = COALESCE(VALUES(mobile10), mobile10),
        name = COALESCE(NULLIF(name, ''), VALUES(name)),
        dob = COALESCE(NULLIF(dob, ''), VALUES(dob)),
        business = COALESCE(NULLIF(business, ''), VALUES(business)),
        city = COALESCE(NULLIF(city, ''), VALUES(city)),
        address = COALESCE(NULLIF(address, ''), VALUES(address)),
        submittedBy = COALESCE(NULLIF(VALUES(submittedBy), ''), submittedBy),
        submittedByName = COALESCE(NULLIF(VALUES(submittedByName), ''), submittedByName),
        updatedAt = CURRENT_TIMESTAMP`,
      [
        officialCustomerId,
        officialCustomerId,
        databaseId,
        resolvedName,
        resolvedMobile,
        clean10Digits(resolvedMobile) || null,
        data.altMobile || dbRec?.altMobile || null,
        data.dob || dbRec?.dob || null,
        data.panNumber || data.pan || dbRec?.panNumber || null,
        resolvedBusiness,
        resolvedCity,
        data.state || dbRec?.state || 'Tamil Nadu',
        data.address || dbRec?.address || null,
        databaseType || data.databaseType || 'new',
        dbRec?.source || existingCust?.source || data.source || 'Bank Login',
        data.assignedRMId || data.assignedTo || dbRec?.assignedTo || null,
        data.assignedRMName || data.assignedName || dbRec?.assignedName || null,
        data.callingStatus || 'OK',
        data.lastCallDate || dbRec?.lastCallDate || null,
        data.nextCallDate || dbRec?.nextCallDate || null,
        data.remarks || dbRec?.remarks || null,
        resolvedSubmittedBy,
        resolvedSubmittedByName,
        dbRec?.referenceFrom || existingCust?.referenceFrom || data.referenceFrom || null
      ]
    );

    // 2. Map customerId <-> databaseId across old_database, calls, leads, docs, services
    if (databaseId) {
      await query(
        `UPDATE old_database SET customerId = ?, isCustomer = TRUE WHERE id = ?`,
        [officialCustomerId, databaseId]
      ).catch(() => {});

      await query(
        `UPDATE calls SET customerId = ?, databaseId = COALESCE(databaseId, ?) WHERE databaseId = ? OR customerId = ?`,
        [officialCustomerId, databaseId, databaseId, databaseId]
      ).catch(() => {});

      await query(
        `UPDATE assign_leads SET customerId = ?, databaseId = COALESCE(databaseId, ?), status = 'Converted to Login' WHERE databaseId = ? OR customerId = ? OR customerId = ?`,
        [officialCustomerId, databaseId, databaseId, databaseId, officialCustomerId]
      ).catch(() => {});

      await query(
        `UPDATE customer_documents SET customerId = ?, databaseId = COALESCE(databaseId, ?) WHERE customerId = ? OR databaseId = ?`,
        [officialCustomerId, databaseId, databaseId, databaseId]
      ).catch(() => {});

      await query(
        `UPDATE customer_services SET customerId = ?, databaseId = COALESCE(databaseId, ?) WHERE customerId = ? OR databaseId = ?`,
        [officialCustomerId, databaseId, databaseId, databaseId]
      ).catch(() => {});
    }

    // Also map any prior calls/leads that matched this mobile number before customerId existed
    if (mob10 && mob10.length === 10) {
      const matchingCalls = await query(`SELECT id, mobile FROM calls WHERE customerId IS NULL OR customerId = ''`).catch(() => []);
      const callIdsToUpdate = matchingCalls.filter(r => clean10Digits(r.mobile) === mob10).map(r => r.id);
      if (callIdsToUpdate.length > 0) {
        const placeholders = callIdsToUpdate.map(() => '?').join(',');
        await query(
          `UPDATE calls SET customerId = ?, databaseId = COALESCE(databaseId, ?) WHERE id IN (${placeholders})`,
          [officialCustomerId, databaseId, ...callIdsToUpdate]
        ).catch(() => {});
      }

      const matchingLeads = await query(`SELECT id, mobile FROM assign_leads WHERE customerId IS NULL OR customerId = '' OR status != 'Converted to Login'`).catch(() => []);
      const leadIdsToUpdate = matchingLeads.filter(r => clean10Digits(r.mobile) === mob10).map(r => r.id);
      if (leadIdsToUpdate.length > 0) {
        const placeholders = leadIdsToUpdate.map(() => '?').join(',');
        await query(
          `UPDATE assign_leads SET customerId = ?, databaseId = COALESCE(databaseId, ?), status = 'Converted to Login' WHERE id IN (${placeholders})`,
          [officialCustomerId, databaseId, ...leadIdsToUpdate]
        ).catch(() => {});
      }
    }

    const customer = await this.getById(officialCustomerId);
    return { customerId: officialCustomerId, databaseId, customer };
  },

  async create(c) {
    const custType = (c.customerType === 'unknown') ? 'unknown' : 'known';
    const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';
    const isNewDb = c.databaseType === 'new';
    const isOfficialCustomer = Boolean(c.isCustomer);

    // If explicitly registering an Official Customer (from Customer Management or Bank Login)
    if (isOfficialCustomer) {
      const mapped = await this.mapCustomerWithDatabase(c);
      if (Array.isArray(c.documents) && c.documents.length > 0) {
        for (const d of c.documents) {
          await this.addDocument(mapped.customerId, d, mapped.databaseId);
        }
      }
      if (Array.isArray(c.services) && c.services.length > 0) {
        for (const s of c.services) {
          await this.addService(mapped.customerId, s, mapped.databaseId);
        }
      }
      return this.getById(mapped.customerId);
    }

    // Raw database contact (New Database or Old Database): DO NOT generate customerId yet!
    const dbId = (c.databaseId && /^DB-\d+$/i.test(c.databaseId))
      ? c.databaseId
      : (c.id && /^DB-\d+$/i.test(c.id))
      ? c.id
      : await getNextDatabaseId();

    const now = new Date();
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const istToday = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
    const dateStr = c.submissionDate || istToday;
    const timeStr = c.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    if (isNewDb) {
      await query(
        `INSERT INTO new_database (
          id, name, mobile, mobile10, business, customerType, contactType,
          source, referenceFrom, location,
          submittedBy, submittedByName, submissionDate, submissionTime
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          mobile10 = COALESCE(VALUES(mobile10), mobile10),
          business = VALUES(business),
          customerType = VALUES(customerType),
          contactType = VALUES(contactType),
          source = VALUES(source),
          referenceFrom = VALUES(referenceFrom),
          location = VALUES(location),
          updatedAt = CURRENT_TIMESTAMP`,
        [
          dbId,
          c.name,
          c.mobile,
          clean10Digits(c.mobile) || null,
          c.business || null,
          custType,
          contactTypeLabel,
          c.source || 'Database',
          c.referenceFrom || null,
          c.location || c.city || null,
          c.submittedBy || 'admin',
          c.submittedByName || 'Admin',
          dateStr,
          timeStr
        ]
      );
      const rows = await query(`SELECT * FROM new_database WHERE id = ? LIMIT 1`, [dbId]);
      return {
        ...rows[0],
        databaseId: dbId,
        customerId: null,
        databaseType: 'new',
        isCustomer: false,
        documents: [],
        services: []
      };
    } else {
      await query(
        `INSERT INTO old_database (
          id, customerId, isCustomer, name, mobile, mobile10, altMobile, dob, panNumber, business,
          city, state, address, customerType, contactType, databaseType, source, referenceFrom,
          location, submittedBy, submittedByName, submissionDate, submissionTime, assignedTo,
          assignedName, callingStatus, lastCallDate, nextCallDate, remarks, reminderRemark,
          reminderDate, reminderTime
        ) VALUES (?, NULL, FALSE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'old', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          mobile10 = COALESCE(VALUES(mobile10), mobile10),
          business = VALUES(business),
          customerType = VALUES(customerType),
          contactType = VALUES(contactType),
          source = VALUES(source),
          referenceFrom = VALUES(referenceFrom),
          updatedAt = CURRENT_TIMESTAMP`,
        [
          dbId,
          c.name,
          c.mobile,
          clean10Digits(c.mobile) || null,
          c.altMobile || null,
          c.dob || null,
          c.panNumber || c.pan || null,
          c.business || null,
          c.city || null,
          c.state || 'Tamil Nadu',
          c.address || null,
          custType,
          contactTypeLabel,
          c.source || null,
          c.referenceFrom || null,
          c.location || c.city || null,
          c.submittedBy || null,
          c.submittedByName || null,
          dateStr,
          timeStr,
          c.assignedTo || null,
          c.assignedName || null,
          c.callingStatus || 'Pending',
          c.lastCallDate || null,
          c.nextCallDate || null,
          c.remarks || null,
          c.reminderRemark || null,
          c.reminderDate || null,
          c.reminderTime || null
        ]
      );
      const rows = await query(`SELECT * FROM old_database WHERE id = ? LIMIT 1`, [dbId]);
      return {
        ...rows[0],
        databaseId: dbId,
        customerId: null,
        databaseType: 'old',
        isCustomer: false,
        documents: [],
        services: []
      };
    }
  },

  async update(id, fields = {}) {
    const normalizedFields = { ...fields };
    if (fields.pan !== undefined && fields.panNumber === undefined) {
      normalizedFields.panNumber = fields.pan;
    }
    if (fields.mobile !== undefined) {
      normalizedFields.mobile10 = clean10Digits(fields.mobile) || null;
    }

    const existingRows = await query(
      `SELECT id, customerId, databaseId, assignedTo, assignedName, name, mobile, mobile10 FROM customers WHERE id = ? OR customerId = ? OR databaseId = ? LIMIT 1`,
      [id, id, id]
    ).catch(() => []);
    const existingCust = existingRows?.[0] || null;

    const allowed = [
      'name', 'mobile', 'mobile10', 'altMobile', 'dob', 'panNumber', 'business', 'city', 'state',
      'address', 'customerType', 'databaseType', 'source', 'assignedTo', 'assignedName',
      'actionedBy', 'actionedByName', 'lastActionedBy', 'lastActionedByName',
      'callingStatus', 'lastCallDate', 'nextCallDate', 'remarks', 'reminderRemark',
      'reminderDate', 'reminderTime', 'isCustomer', 'customerId', 'databaseId',
      'submittedBy', 'submittedByName', 'referenceFrom', 'docCollectionStatus'
    ];
    const updates = [];
    const values = [];
    const oldUpdates = [];
    const oldValues = [];

    for (const key of Object.keys(normalizedFields)) {
      if (allowed.includes(key)) {
        updates.push(`${key} = ?`);
        values.push(normalizedFields[key]);
        // old_database has no databaseId column
        if (key !== 'databaseId') {
          oldUpdates.push(`${key} = ?`);
          oldValues.push(normalizedFields[key]);
        }
      }
    }

    if (updates.length > 0) {
      await query(
        `UPDATE customers SET ${updates.join(', ')} WHERE id = ? OR customerId = ? OR databaseId = ?`,
        [...values, id, id, id]
      );

      if (oldUpdates.length > 0) {
        await query(
          `UPDATE old_database SET ${oldUpdates.join(', ')} WHERE id = ? OR customerId = ?`,
          [...oldValues, id, id]
        );
      }
    }

    const newDbFields = { ...normalizedFields };
    if (newDbFields.location === undefined && newDbFields.city !== undefined) {
      newDbFields.location = newDbFields.city;
    }
    const newDbAllowed = ['name', 'mobile', 'mobile10', 'business', 'customerType', 'source', 'referenceFrom', 'location', 'docCollectionStatus'];
    const newUpdates = [];
    const newValues = [];
    for (const k of Object.keys(newDbFields)) {
      if (newDbAllowed.includes(k)) {
        newUpdates.push(`${k} = ?`);
        newValues.push(newDbFields[k]);
      }
    }
    if (newUpdates.length > 0) {
      let newDbTargetId = id;
      if (String(id || '').startsWith('RA-CUST-')) {
        const cRows = await query(
          `SELECT databaseId FROM customers WHERE id = ? OR customerId = ? LIMIT 1`,
          [id, id]
        );
        if (cRows[0]?.databaseId) newDbTargetId = cRows[0].databaseId;
      }
      await query(
        `UPDATE new_database SET ${newUpdates.join(', ')} WHERE id = ?`,
        [...newValues, newDbTargetId]
      );
    }

    // Sync denormalized owner/contact updates to linked bank_logins and assign_leads
    const linkCustId = existingCust?.customerId || (String(id || '').startsWith('RA-CUST-') ? id : null);
    const linkDbId = existingCust?.databaseId || (!String(id || '').startsWith('RA-CUST-') ? id : null);
    const blUpdates = [];
    const blValues = [];
    if (normalizedFields.name !== undefined) {
      blUpdates.push('customerName = ?');
      blValues.push(normalizedFields.name);
    }
    if (normalizedFields.mobile !== undefined) {
      blUpdates.push('mobile = ?', 'mobile10 = ?');
      blValues.push(normalizedFields.mobile, normalizedFields.mobile10);
    }
    if (normalizedFields.assignedTo !== undefined) {
      blUpdates.push('assignedRMId = ?');
      blValues.push(normalizedFields.assignedTo || null);
    }
    if (normalizedFields.assignedName !== undefined) {
      blUpdates.push('assignedRMName = ?');
      blValues.push(normalizedFields.assignedName || null);
    }
    if (blUpdates.length > 0 && (linkCustId || linkDbId || id)) {
      const clauses = [];
      const whereParams = [];
      if (linkCustId) { clauses.push('customerId = ?'); whereParams.push(linkCustId); }
      if (linkDbId) { clauses.push('databaseId = ?'); whereParams.push(linkDbId); }
      if (clauses.length === 0) { clauses.push('customerId = ?'); whereParams.push(id); }
      await query(
        `UPDATE bank_logins SET ${blUpdates.join(', ')} WHERE ${clauses.join(' OR ')}`,
        [...blValues, ...whereParams]
      ).catch(() => {});
    }

    const leadUpdates = [];
    const leadValues = [];
    if (normalizedFields.name !== undefined) {
      leadUpdates.push('customerName = ?');
      leadValues.push(normalizedFields.name);
    }
    if (normalizedFields.mobile !== undefined) {
      leadUpdates.push('mobile = ?', 'mobile10 = ?');
      leadValues.push(normalizedFields.mobile, normalizedFields.mobile10);
    }
    if (leadUpdates.length > 0 && (linkCustId || linkDbId || id)) {
      const clauses = [];
      const whereParams = [];
      if (linkCustId) { clauses.push('customerId = ?'); whereParams.push(linkCustId); }
      if (linkDbId) { clauses.push('databaseId = ?'); whereParams.push(linkDbId); }
      if (clauses.length === 0) { clauses.push('customerId = ?'); whereParams.push(id); }
      await query(
        `UPDATE assign_leads SET ${leadUpdates.join(', ')} WHERE ${clauses.join(' OR ')}`,
        [...leadValues, ...whereParams]
      ).catch(() => {});
    }

    return this.getById(id);
  },

  async delete(id) {
    const custRows = await query(
      `SELECT id, customerId, databaseId FROM customers WHERE id = ? OR customerId = ? OR databaseId = ? LIMIT 1`,
      [id, id, id]
    );
    const linkedDbId = custRows[0]?.databaseId || null;
    const linkedCustId = custRows[0]?.customerId || null;

    // Block deletion if linked bank logins exist so financial records are never orphaned
    const blCheckClauses = [];
    const blCheckParams = [];
    if (linkedCustId) { blCheckClauses.push('customerId = ?'); blCheckParams.push(linkedCustId); }
    if (linkedDbId) { blCheckClauses.push('databaseId = ?'); blCheckParams.push(linkedDbId); }
    if (id) { blCheckClauses.push('customerId = ?', 'databaseId = ?'); blCheckParams.push(id, id); }
    if (blCheckClauses.length > 0) {
      const blRows = await query(
        `SELECT COUNT(*) AS cnt FROM bank_logins WHERE ${blCheckClauses.join(' OR ')}`,
        blCheckParams
      );
      const blCnt = Number(blRows?.[0]?.cnt || 0);
      if (blCnt > 0) {
        const err = new Error(`Cannot delete customer because ${blCnt} linked Bank Login record(s) exist. Delete or unlink the Bank Logins first.`);
        err.status = 409;
        throw err;
      }
    }

    await query(`DELETE FROM customer_documents WHERE customerId = ? OR databaseId = ?`, [id, linkedDbId || id]);
    await query(`DELETE FROM customer_services WHERE customerId = ? OR databaseId = ?`, [id, linkedDbId || id]);
    await query(`DELETE FROM customers WHERE id = ? OR customerId = ? OR databaseId = ?`, [id, id, id]);
    if (linkedDbId) {
      await query(`DELETE FROM new_database WHERE id = ? OR id = ?`, [id, linkedDbId]);
    } else {
      await query(`DELETE FROM new_database WHERE id = ?`, [id]);
    }
    await query(`DELETE FROM old_database WHERE id = ? OR customerId = ? OR id = ?`, [id, linkedCustId || id, linkedDbId || id]);
    return true;
  },

  async addDocument(customerId, doc = {}, databaseId = null, uploadedFile = null) {
    const { buffer, mimeType, sizeBytes, originalName } = extractBinaryFromDoc(doc, uploadedFile);

    let resolvedDbId = databaseId || doc.databaseId || (!String(customerId || '').startsWith('RA-CUST-') ? customerId : null);
    if (!resolvedDbId && customerId) {
      const cRows = await query(
        `SELECT databaseId FROM customers WHERE id = ? OR customerId = ? LIMIT 1`,
        [customerId, customerId]
      ).catch(() => []);
      if (cRows[0]?.databaseId) resolvedDbId = cRows[0].databaseId;
    }

    // Automatically gzip-compress large binary payloads (>= 128 KB) when smaller than original bytes
    let storedBuffer = buffer;
    let compression = null;
    if (buffer && buffer.length >= 128 * 1024) {
      try {
        const gzipped = zlib.gzipSync(buffer, { level: 6 });
        if (gzipped.length < buffer.length) {
          storedBuffer = gzipped;
          compression = 'gzip';
        }
      } catch (zipErr) {
        // Keep raw buffer if compression fails
      }
    }

    const fileName = String(doc.name || originalName || 'document.pdf').trim();
    const category = String(doc.category || 'KYC').trim();
    const docTitle = String(doc.docTitle || doc.name || originalName || 'Document').trim();
    let sizeLabel = doc.size ? String(doc.size).split('→').pop().trim() : '—';
    if (sizeBytes) {
      sizeLabel = compression === 'gzip'
        ? formatFileSizeLabel(storedBuffer.length)
        : formatFileSizeLabel(sizeBytes);
    }

    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const istToday = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;

    const docId = await withIdLock('customer_documents', async () => {
      const dupRows = await query(
        `SELECT id FROM customer_documents
         WHERE (customerId = ? OR (? IS NOT NULL AND databaseId = ?))
           AND (LOWER(name) = LOWER(?) OR (LOWER(category) = LOWER(?) AND LOWER(docTitle) = LOWER(?)))
         LIMIT 1`,
        [customerId, resolvedDbId, resolvedDbId, fileName, category, docTitle]
      );
      if (dupRows.length > 0) {
        const err = new Error(`Duplicate document: "${fileName}" (${category} - ${docTitle}) already exists for this customer.`);
        err.status = 409;
        throw err;
      }

      const nextDocId = await getNextSequentialId('customer_documents', 'DOC');
      const storedUrl = storedBuffer
        ? `/api/customers/${encodeURIComponent(customerId)}/documents/${encodeURIComponent(nextDocId)}/file`
        : (doc.url && !String(doc.url).startsWith('data:') ? doc.url : null);

      await pool.query(
        `INSERT INTO customer_documents (id, customerId, databaseId, category, name, docTitle, size, mimeType, compression, uploadDate, url, fileData)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nextDocId,
          customerId,
          resolvedDbId || null,
          category,
          fileName,
          docTitle,
          sizeLabel,
          mimeType || 'application/octet-stream',
          compression,
          doc.uploadDate || istToday,
          storedUrl,
          storedBuffer || null
        ]
      );
      return nextDocId;
    });
    const rows = await query(`SELECT ${DOC_META_SELECT} FROM customer_documents WHERE id = ?`, [docId]);
    return normalizeDocMeta(rows[0]);
  },

  async getDocumentBinary(customerId, docId) {
    const [rows] = await pool.query(
      `SELECT id, customerId, databaseId, name, docTitle, mimeType, compression, size, url, fileData
       FROM customer_documents
       WHERE id = ? AND (customerId = ? OR databaseId = ?)
       LIMIT 1`,
      [docId, customerId, customerId]
    );
    const doc = rows[0] || null;
    if (!doc || !doc.fileData) return doc;
    if (doc.compression === 'gzip') {
      return {
        ...doc,
        fileData: zlib.gunzipSync(doc.fileData)
      };
    }
    return doc;
  },

  async deleteDocument(customerId, docId) {
    await query(`DELETE FROM customer_documents WHERE id = ? AND (customerId = ? OR databaseId = ?)`, [docId, customerId, customerId]);
    return true;
  },

  async addService(customerId, service, databaseId = null) {
    const serviceId = await getNextSequentialId('customer_services', 'SRV');
    await query(
      `INSERT INTO customer_services (id, customerId, databaseId, serviceName, status, requestDate, details, remarks, createdBy, createdByName)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        serviceId,
        customerId,
        databaseId || service.databaseId || (!String(customerId || '').startsWith('RA-CUST-') ? customerId : null),
        service.serviceName || service.name || 'Financial Service',
        service.status || 'In Review',
        service.requestDate || (() => { const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000); return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`; })(),
        service.details || null,
        service.remarks || null,
        service.createdBy || null,
        service.createdByName || null
      ]
    );
    const rows = await query(`SELECT * FROM customer_services WHERE id = ?`, [serviceId]);
    return rows[0];
  },

  async updateService(customerId, serviceId, updates = {}) {
    const allowed = ['serviceName', 'status', 'requestDate', 'details', 'remarks'];
    const fields = [];
    const values = [];

    for (const key of allowed) {
      if (updates[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(updates[key] === '' ? null : updates[key]);
      }
    }

    if (fields.length > 0) {
      values.push(serviceId, customerId, customerId);
      await query(
        `UPDATE customer_services SET ${fields.join(', ')} WHERE id = ? AND (customerId = ? OR databaseId = ?)`,
        values
      );
    }

    const rows = await query(
      `SELECT * FROM customer_services WHERE id = ? AND (customerId = ? OR databaseId = ?)`,
      [serviceId, customerId, customerId]
    );
    return rows[0] || null;
  },

  async deleteService(customerId, serviceId) {
    await query(
      `DELETE FROM customer_services WHERE id = ? AND (customerId = ? OR databaseId = ?)`,
      [serviceId, customerId, customerId]
    );
    return true;
  },

  async checkMobile(mobile, excludeRecord = null) {
    const m10 = clean10Digits(mobile);
    if (!m10 || m10.length !== 10) {
      return { exists: false };
    }

    const excludeSet = new Set(
      [excludeRecord?.id, excludeRecord?.customerId, excludeRecord?.databaseId]
        .filter(Boolean)
        .map(v => String(v))
    );
    const isExcluded = (row) => {
      if (excludeSet.size === 0 || !row) return false;
      return [row.id, row.customerId, row.databaseId].some(v => v && excludeSet.has(String(v)));
    };

    // Indexed B-Tree lookups (O(log N)) across all tables in parallel
    const [newRows, oldRows, custRows, leadRows] = await Promise.all([
      query(`SELECT id, name, mobile, customerType FROM new_database WHERE mobile10 = ? LIMIT 5`, [m10]).catch(() => []),
      query(`SELECT id, customerId, name, mobile, customerType FROM old_database WHERE mobile10 = ? LIMIT 5`, [m10]).catch(() => []),
      query(`SELECT id, customerId, databaseId, name, mobile, databaseType, customerType FROM customers WHERE mobile10 = ? LIMIT 5`, [m10]).catch(() => []),
      query(`SELECT id, customerId, databaseId, customerName, mobile, databaseType FROM assign_leads WHERE mobile10 = ? LIMIT 5`, [m10]).catch(() => [])
    ]);

    const newMatch = newRows.find(r => !isExcluded(r));
    if (newMatch) {
      return {
        exists: true,
        id: newMatch.id,
        name: newMatch.name || 'Unknown',
        mobile: newMatch.mobile,
        databaseType: 'new',
        location: 'NEW Database'
      };
    }
    const oldMatch = oldRows.find(r => !isExcluded(r));
    if (oldMatch) {
      return {
        exists: true,
        id: oldMatch.id,
        name: oldMatch.name || 'Unknown',
        mobile: oldMatch.mobile,
        databaseType: 'old',
        location: 'OLD Database'
      };
    }
    const custMatch = custRows.find(r => !isExcluded(r));
    if (custMatch) {
      const dbType = custMatch.databaseType || 'new';
      return {
        exists: true,
        id: custMatch.customerId || custMatch.id,
        name: custMatch.name || 'Unknown',
        mobile: custMatch.mobile,
        databaseType: dbType,
        location: `${String(dbType).toUpperCase()} Database`
      };
    }
    const leadMatch = leadRows.find(r => !isExcluded(r));
    if (leadMatch) {
      const dbType = leadMatch.databaseType || 'new';
      return {
        exists: true,
        id: leadMatch.id,
        name: leadMatch.customerName || 'Unknown',
        mobile: leadMatch.mobile,
        databaseType: dbType,
        location: 'Assign Lead'
      };
    }

    return { exists: false };
  },

  async lookupByMobile(mobile, currentUser = null) {
    const m10 = clean10Digits(mobile);
    if (!m10 || m10.length !== 10) {
      return {
        foundInDb: false,
        matchedCustomer: null,
        matchedLead: null,
        matchedLogins: [],
        alerts: []
      };
    }

    // Parallel B-Tree indexed queries across all tables (scales cleanly to 10+ lakh records)
    const [custRows, newRows, oldRows, leadRows, loginRows, callRows] = await Promise.all([
      query(`SELECT * FROM customers WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => []),
      query(`SELECT * FROM new_database WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => []),
      query(`SELECT * FROM old_database WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => []),
      query(`SELECT * FROM assign_leads WHERE mobile10 = ? ORDER BY createdAt DESC LIMIT 5`, [m10]).catch(() => []),
      query(`SELECT * FROM bank_logins WHERE mobile10 = ? ORDER BY createdAt DESC`, [m10]).catch(() => []),
      query(`SELECT * FROM calls WHERE mobile10 = ? ORDER BY createdAt DESC, calledAt DESC LIMIT 1`, [m10]).catch(() => [])
    ]);

    const cust = custRows[0] || null;
    const newRec = newRows[0] || null;
    const oldRec = oldRows[0] || null;
    const matchedLead = leadRows[0] || null;
    const lastCall = callRows[0] || null;

    let matchedCustomer = null;
    if (cust) {
      const isOff = Boolean(cust.isCustomer) && String(cust.customerId || cust.id || '').startsWith('RA-CUST-');
      matchedCustomer = {
        ...cust,
        databaseId: cust.databaseId || newRec?.id || oldRec?.id || (!String(cust.id || '').startsWith('RA-CUST-') ? cust.id : null),
        customerId: isOff ? (cust.customerId || cust.id) : null,
        isCustomer: isOff,
        city: cust.city || newRec?.location || oldRec?.city || oldRec?.location || ''
      };
    } else if (oldRec) {
      const isOff = Boolean(oldRec.isCustomer) && String(oldRec.customerId || '').startsWith('RA-CUST-');
      matchedCustomer = {
        ...oldRec,
        databaseId: oldRec.id,
        customerId: isOff ? oldRec.customerId : null,
        databaseType: 'old',
        isCustomer: isOff
      };
    } else if (newRec) {
      const lastOutcome = lastCall?.outcome || '';
      const isOpenShared = lastOutcome === 'Not Attend' || lastOutcome === 'No Need';
      matchedCustomer = {
        ...newRec,
        databaseId: newRec.id,
        customerId: null,
        databaseType: 'new',
        isCustomer: false,
        city: newRec.location || '',
        callingStatus: lastOutcome || 'Pending',
        reminderDate: lastCall?.reminderDate || '',
        assignedTo: isOpenShared ? '' : (matchedLead?.assignedToId || lastCall?.callerId || ''),
        assignedName: isOpenShared ? '' : (matchedLead?.assignedToName || lastCall?.callerName || ''),
        actionedBy: isOpenShared ? '' : (matchedLead?.actionedBy || lastCall?.callerId || '')
      };
    }

    const foundInDb = Boolean(matchedCustomer || matchedLead || loginRows.length > 0);
    const alerts = [];
    const currentUserId = currentUser?.id;
    const currentRoleLower = String(currentUser?.role || '').trim().toLowerCase();
    const isGlobalLookupRole = !currentUserId || ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(currentRoleLower);

    if (loginRows.length > 0) {
      alerts.push({
        type: 'existing-logins',
        severity: 'info',
        count: loginRows.length,
        logins: loginRows,
        message: `Customer already has ${loginRows.length} Bank Login${loginRows.length > 1 ? 's' : ''} on file: ${loginRows.map(l => `${l.bankName} (${l.status}${l.assignedRMName ? ` • ${l.assignedRMName}` : ''})`).join(', ')}. You can add an additional bank login below.`
      });
    }

    const isTransferredToCurrentUser = Boolean(
      currentUserId &&
      matchedLead?.assignmentType === 'transfer_case' &&
      matchedLead?.assignedToId === currentUserId
    );
    const isLeadParticipant = Boolean(
      currentUserId &&
      matchedLead &&
      [
        matchedLead.assignedToId,
        matchedLead.docCollectionAssigneeId,
        matchedLead.assignedById,
        matchedLead.docCollectionAssignedById,
        matchedLead.originalRmId
      ].includes(currentUserId)
    );
    const ownsAnyLogin = Boolean(
      currentUserId &&
      loginRows.some(l => [l.assignedRMId, l.createdBy, l.submittedBy].includes(currentUserId))
    );

    const isOpenSharedFollow =
      matchedCustomer?.callingStatus === 'Not Attend' ||
      matchedCustomer?.callingStatus === 'No Need';
    const followerId = isOpenSharedFollow ? '' : (matchedCustomer?.assignedTo || matchedCustomer?.actionedBy);
    const followerName = matchedCustomer?.assignedName || matchedCustomer?.actionedByName;
    const otherLoginOwner = loginRows.find(l => {
      const ownerId = l.assignedRMId || l.createdBy || l.submittedBy;
      return ownerId && currentUserId && ownerId !== currentUserId;
    });

    if (!isGlobalLookupRole && currentUserId) {
      if (followerId && followerId !== currentUserId && !isTransferredToCurrentUser && !isLeadParticipant && !ownsAnyLogin) {
        alerts.push({
          type: 'follow',
          severity: 'danger',
          message: 'Alert: This customer is currently being followed up by another executive.'
        });
      } else if (matchedLead && matchedLead.assignedToId && matchedLead.assignedToId !== currentUserId && !isTransferredToCurrentUser && !isLeadParticipant && !ownsAnyLogin) {
        alerts.push({
          type: 'follow',
          severity: 'danger',
          message: 'Alert: This customer is currently assigned to another executive in Leads.'
        });
      } else if (loginRows.length > 0 && !ownsAnyLogin && !isLeadParticipant && !isTransferredToCurrentUser && otherLoginOwner) {
        alerts.push({
          type: 'follow',
          severity: 'danger',
          message: "Alert: Another executive already manages this customer's Bank Login(s)."
        });
      }
    }

    const hasDanger = alerts.some(a => a.severity === 'danger');
    if (hasDanger) {
      const sanitizedAlerts = alerts
        .filter(a => a.severity === 'danger')
        .map(({ type, severity, message }) => ({ type, severity, message }));
      return {
        foundInDb: true,
        matchedCustomer: null,
        matchedLead: null,
        matchedLogins: [],
        alerts: sanitizedAlerts
      };
    }

    return {
      foundInDb,
      matchedCustomer,
      matchedLead,
      matchedLogins: loginRows,
      alerts
    };
  }
};

module.exports = customerModel;
