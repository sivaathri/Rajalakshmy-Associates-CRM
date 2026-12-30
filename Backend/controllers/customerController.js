const customerModel = require('../models/customerModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');
const { SAFE_INLINE_MIMES } = require('../utils/uploadValidation');

const CUST_GLOBAL_ROLES = ['admin', 'ops', 'operations', 'manager'];
const getCustomerScope = (cust) => ({
  roles: CUST_GLOBAL_ROLES,
  userIds: [cust?.submittedBy, cust?.assignedTo, cust?.actionedBy, cust?.lastActionedBy].filter(Boolean)
});

const canAccessCustomerRecord = async (user, customer) => {
  if (!user || !customer) return false;
  const roleLower = String(user.role || '').trim().toLowerCase();
  if (['admin', 'ops', 'operations', 'manager'].includes(roleLower)) return true;

  const uid = user.id;
  if (
    customer.submittedBy === uid ||
    customer.assignedTo === uid ||
    customer.actionedBy === uid ||
    customer.lastActionedBy === uid
  ) {
    return true;
  }

  if (roleLower === 'rm') {
    const status = customer.callingStatus || 'Pending';
    if (status === 'Not Attend' || status === 'No Need') return true;
    if ((status === 'Pending' || !customer.callingStatus) && !customer.assignedTo) return true;
  }

  if (roleLower === 'sales manager' && customer.referenceFrom) {
    const refText = String(customer.referenceFrom).toLowerCase();
    if (refText.includes(String(user.name || uid).toLowerCase())) return true;
  }

  const candidateIds = [customer.id, customer.customerId, customer.databaseId].filter(Boolean);
  const custMob10 = String(customer.mobile || '').replace(/\D/g, '').slice(-10);
  if (candidateIds.length > 0 || custMob10.length === 10) {
    const idPlaceholders = candidateIds.map(() => '?').join(', ');
    const leadMatchClauses = [];
    const leadMatchParams = [];
    if (candidateIds.length > 0) {
      leadMatchClauses.push(`customerId IN (${idPlaceholders})`, `databaseId IN (${idPlaceholders})`);
      leadMatchParams.push(...candidateIds, ...candidateIds);
    }
    if (custMob10.length === 10) {
      leadMatchClauses.push(`(mobile10 = ? AND (assignedToId = ? OR docCollectionAssigneeId = ?))`);
      leadMatchParams.push(custMob10, uid, uid);
    }
    const linkedLead = await query(
      `SELECT id FROM assign_leads
       WHERE (${leadMatchClauses.join(' OR ')})
         AND (assignedToId = ? OR docCollectionAssigneeId = ? OR assignedById = ? OR docCollectionAssignedById = ? OR originalRmId = ?)
       LIMIT 1`,
      [...leadMatchParams, uid, uid, uid, uid, uid]
    ).catch(() => []);
    if (linkedLead.length > 0) return true;
  }

  if (candidateIds.length > 0) {
    const placeholders = candidateIds.map(() => '?').join(', ');
    const linkedLogin = await query(
      `SELECT id FROM bank_logins
       WHERE (customerId IN (${placeholders}) OR databaseId IN (${placeholders}))
         AND (assignedRMId = ? OR createdBy = ? OR submittedBy = ?)
       LIMIT 1`,
      [...candidateIds, ...candidateIds, uid, uid, uid]
    ).catch(() => []);
    if (linkedLogin.length > 0) return true;

    const latestCall = await query(
      `SELECT callerId FROM calls
       WHERE databaseId IN (${placeholders}) OR customerId IN (${placeholders})
       ORDER BY createdAt DESC, calledAt DESC LIMIT 1`,
      [...candidateIds, ...candidateIds]
    ).catch(() => []);
    if (latestCall[0]?.callerId === uid && (!customer.assignedTo || customer.assignedTo === uid)) {
      return true;
    }
  }

  return false;
};

const customerController = {
  async getAll(req, res) {
    try {
      let customers = await customerModel.getAll(req.user?.id, req.user?.role, req.user?.name);
      const {
        search,
        isCustomer,
        databaseType,
        customerType,
        source,
        state,
        submittedBy,
        assignedOrActedBy,
        callingStatus,
        flowStatus,
        telecallingMode,
        startDate,
        endDate,
        searchScope
      } = req.query || {};

      if (isCustomer === '1' || isCustomer === 'true') {
        customers = customers.filter(c => c.isCustomer || (c.services && c.services.length > 0));
      } else if (isCustomer === '0' || isCustomer === 'false') {
        customers = customers.filter(c => !c.isCustomer);
      }

      if (databaseType && databaseType !== 'all') {
        customers = customers.filter(c => c.databaseType === databaseType);
      }
      if (customerType && customerType !== 'all') {
        customers = customers.filter(c => c.customerType === customerType);
      }
      if (source && source !== 'All' && source !== 'all') {
        customers = customers.filter(c => c.source === source);
      }
      if (state && state !== 'All' && state !== 'all') {
        customers = customers.filter(c => c.state === state);
      }
      if (submittedBy) {
        customers = customers.filter(c => c.submittedBy === submittedBy);
      }
      if (assignedOrActedBy) {
        customers = customers.filter(c =>
          c.actionedBy === assignedOrActedBy ||
          c.assignedTo === assignedOrActedBy ||
          (['Not Attend', 'No Need'].includes(c.callingStatus) && (
            c.lastActionedBy === assignedOrActedBy ||
            (Array.isArray(c.actedByIds) && c.actedByIds.includes(assignedOrActedBy))
          ))
        );
      }
      if (callingStatus && callingStatus !== 'All') {
        if (callingStatus === 'actioned') {
          customers = customers.filter(c => ['OK', 'Not Attend', 'No Need', 'Field Visit'].includes(c.callingStatus));
        } else if (callingStatus === 'ok_field_visit') {
          customers = customers.filter(c => ['OK', 'Field Visit', 'Not Attend', 'No Need', 'Reminder'].includes(c.callingStatus));
        } else {
          customers = customers.filter(c => c.callingStatus === callingStatus);
        }
      }
      if (telecallingMode === 'fresh') {
        customers = customers.filter(c => {
          if (c.status === 'Lead' || ['OK', 'Field Visit', 'Reminder'].includes(c.callingStatus)) return false;
          if (c.callingStatus === 'Not Attend' || c.callingStatus === 'No Need') return true;
          return (c.callingStatus === 'Pending' || !c.callingStatus) && !c.actionedBy;
        });
      }
      if (startDate || endDate) {
        customers = customers.filter(c => {
          const d = String(c.createdAt || c.submissionDate || c.lastCallDate || '').slice(0, 10);
          if (!d) return false;
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        });
      }
      if (flowStatus && flowStatus !== 'All' && flowStatus !== 'all') {
        const clean10 = (val) => String(val || '').replace(/\D/g, '').slice(-10);
        const [allBankLogins, allLeads] = await Promise.all([
          query(`SELECT customerId, databaseId, mobile, mobile10, status FROM bank_logins`).catch(() => []),
          query(`SELECT customerId, databaseId, mobile, mobile10, docCollectionStatus FROM assign_leads`).catch(() => [])
        ]);

        const loginsByCustId = new Map();
        const loginsByMob = new Map();
        for (const b of allBankLogins) {
          if (b.customerId) {
            if (!loginsByCustId.has(b.customerId)) loginsByCustId.set(b.customerId, []);
            loginsByCustId.get(b.customerId).push(b);
          }
          const m = b.mobile10 || clean10(b.mobile);
          if (m && m.length === 10) {
            if (!loginsByMob.has(m)) loginsByMob.set(m, []);
            loginsByMob.get(m).push(b);
          }
        }

        const leadsByCustId = new Map();
        const leadsByDbId = new Map();
        const leadsByMob = new Map();
        for (const l of allLeads) {
          if (l.customerId) {
            if (!leadsByCustId.has(l.customerId)) leadsByCustId.set(l.customerId, []);
            leadsByCustId.get(l.customerId).push(l);
          }
          if (l.databaseId) {
            if (!leadsByDbId.has(l.databaseId)) leadsByDbId.set(l.databaseId, []);
            leadsByDbId.get(l.databaseId).push(l);
          }
          const m = l.mobile10 || clean10(l.mobile);
          if (m && m.length === 10) {
            if (!leadsByMob.has(m)) leadsByMob.set(m, []);
            leadsByMob.get(m).push(l);
          }
        }

        const getFlowLabel = (c) => {
          const mob10 = clean10(c.mobile);
          const linkedLogins = [
            ...(c.customerId ? (loginsByCustId.get(c.customerId) || []) : []),
            ...(c.id && c.id !== c.customerId ? (loginsByCustId.get(c.id) || []) : []),
            ...(mob10.length === 10 ? (loginsByMob.get(mob10) || []) : [])
          ];
          if (linkedLogins.some(b => b.status === 'Disbursed')) return 'Disbursed';
          const inProgress = linkedLogins.find(b => b.status !== 'Rejected');
          if (inProgress) return `Bank Login (${inProgress.status || 'In Progress'})`;
          if (linkedLogins.some(b => b.status === 'Rejected')) return 'Rejected';

          const linkedLeads = [
            ...(c.customerId ? (leadsByCustId.get(c.customerId) || []) : []),
            ...(c.id ? (leadsByCustId.get(c.id) || []) : []),
            ...(c.id ? (leadsByDbId.get(c.id) || []) : []),
            ...(c.databaseId ? (leadsByDbId.get(c.databaseId) || []) : []),
            ...(mob10.length === 10 ? (leadsByMob.get(mob10) || []) : [])
          ];
          const isDocsCollected =
            c.docCollectionStatus === 'Documents Collected' ||
            linkedLeads.some(l => l.docCollectionStatus === 'Documents Collected') ||
            (Array.isArray(c.documents) && c.documents.length > 0);
          return isDocsCollected ? 'Documents Collected' : 'Pending Docs';
        };

        const targetFlow = String(flowStatus).trim();
        customers = customers.filter(c => {
          const label = getFlowLabel(c);
          if (targetFlow === 'Bank Login (In Progress)' || targetFlow === 'Bank Login') {
            return label === targetFlow || label.startsWith('Bank Login');
          }
          return label === targetFlow;
        });
      }

      if (search) {
        const searchFields = searchScope === 'contact_id'
          ? ['id', 'customerId', 'databaseId', 'name', 'mobile', 'altMobile']
          : ['id', 'customerId', 'databaseId', 'name', 'mobile', 'altMobile', 'business', 'city', 'source', 'panNumber', 'submittedByName', 'actionedByName', 'assignedName', 'lastActionedByName'];
        customers = customers.filter(c => matchesTextQuery(c, search, searchFields));
      }

      if (['ok_field_visit', 'OK', 'Field Visit', 'Not Attend', 'No Need', 'Reminder', 'actioned'].includes(callingStatus)) {
        const toTime = (rec) => {
          const raw = rec.updatedAt || rec.createdAt || rec.lastCallDate || rec.submissionDate || '';
          const ts = raw ? new Date(raw).getTime() : 0;
          return Number.isFinite(ts) ? ts : 0;
        };
        const toNumId = (rec) => {
          const m = String(rec.databaseId || rec.customerId || rec.id || '').match(/(\d+)$/);
          return m ? Number(m[1]) : 0;
        };
        customers.sort((a, b) => {
          const diff = toTime(b) - toTime(a);
          if (diff !== 0) return diff;
          return toNumId(b) - toNumId(a);
        });
      }

      const pagination = parsePagination(req);
      return res.json(paginateRows(customers, pagination));
    } catch (error) {
      console.error('[Customer Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const customer = await customerModel.getById(req.params.id);
      if (!customer) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      const allowed = await canAccessCustomerRecord(req.user, customer);
      if (!allowed) {
        return res.status(403).json({ success: false, message: 'Forbidden: you do not have access to this customer record.' });
      }
      return res.json({ success: true, data: customer });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async getNextId(req, res) {
    try {
      const nextId = await customerModel.getNextCustomerId();
      return res.json({ success: true, nextId });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async checkMobile(req, res) {
    try {
      const result = await customerModel.checkMobile(req.params.mobile);
      if (!result?.exists) {
        return res.json({ success: true, exists: false });
      }
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (!isGlobalRole) {
        const existing = result.id ? await customerModel.getById(result.id) : null;
        const allowed = existing ? await canAccessCustomerRecord(req.user, existing) : false;
        if (!allowed) {
          return res.json({ success: true, exists: true });
        }
      }
      return res.json({ success: true, ...result });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async lookupMobile(req, res) {
    try {
      const result = await customerModel.lookupByMobile(req.params.mobile, req.user);
      return res.json({ success: true, ...result });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const body = req.body || {};
      const customerType = String(body.customerType || 'known').toLowerCase();
      const rawName = String(body.name || '').trim();
      const rawMobile = String(body.mobile || '').trim();
      const m10 = rawMobile.replace(/\D/g, '').slice(-10);

      if (customerType !== 'unknown' && !rawName) {
        return res.status(400).json({ success: false, message: 'Customer name is required.' });
      }
      if (!rawMobile || !/^[6-9]\d{9}$/.test(m10)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).' });
      }

      const rawPan = body.panNumber ?? body.pan;
      const pan = rawPan !== undefined && rawPan !== null ? String(rawPan).trim().toUpperCase() : '';
      if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
        return res.status(400).json({ success: false, message: 'Invalid PAN Card Number format (expected e.g. ABCDE1234F).' });
      }
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (body.assignedTo) {
        const { query } = require('../config/db');
        const uRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [String(body.assignedTo).trim()]);
        if (uRows?.[0] && String(uRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
          return res.status(400).json({
            success: false,
            message: `Cannot assign customer to Inactive employee ${uRows[0].name || body.assignedTo}.`
          });
        }
      }
      const customerPayload = isGlobalRole
        ? {
            ...(req.body || {}),
            ...(rawPan !== undefined ? { panNumber: pan || null } : {}),
            submittedBy: req.body?.submittedBy || req.user?.id || '',
            submittedByName: req.body?.submittedByName || req.user?.name || ''
          }
        : {
            ...(req.body || {}),
            ...(rawPan !== undefined ? { panNumber: pan || null } : {}),
            submittedBy: req.user?.id || '',
            submittedByName: req.user?.name || '',
            createdBy: req.user?.id || '',
            createdByName: req.user?.name || ''
          };
      const { withIdLock } = require('../utils/idGenerator');
      const customer = await withIdLock('customer_create', async () => {
        if (customerPayload.mobile && !customerPayload.databaseId && !customerPayload.id) {
          const dup = await customerModel.checkMobile(customerPayload.mobile);
          if (dup?.exists) {
            const err = new Error(`Mobile number already exists in ${dup.location || 'database'}.`);
            err.status = 409;
            throw err;
          }
        }
        return customerModel.create(customerPayload);
      });
      emitScoped(getCustomerScope(customer), 'customer:created', customer);
      return res.status(201).json({ success: true, message: 'Customer created successfully', data: customer });
    } catch (error) {
      console.error('[Customer Create Error]', error);
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isEditorRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      const body = req.body || {};
      const existingCust = await customerModel.getById(req.params.id);
      if (!existingCust) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      if (!isEditorRole) {
        const allowed = await canAccessCustomerRecord(req.user, existingCust);
        if (!allowed) {
          return res.status(403).json({ success: false, message: 'Forbidden: you do not have access to this customer record.' });
        }
        const allowedFieldSet = callerRole === 'sales manager'
          ? new Set(['docCollectionStatus'])
          : new Set([
              'callingStatus', 'reminderDate', 'reminderRemark', 'lastCallDate', 'lastCalledDate',
              'nextCallDate', 'remarks', 'assignedTo', 'assignedName',
              'actionedBy', 'actionedByName', 'lastActionedBy', 'lastActionedByName', 'docCollectionStatus'
            ]);
        const disallowedKeys = Object.keys(body).filter(k => !allowedFieldSet.has(k));
        if (disallowedKeys.length > 0) {
          return res.status(403).json({
            success: false,
            message: callerRole === 'sales manager'
              ? 'Forbidden: Sales Manager can only update document collection status on assigned customer records.'
              : 'Forbidden: only Admin, Manager, or Ops roles can edit customer profile details.'
          });
        }
        if (callerRole === 'rm') {
          const uid = String(req.user?.id || '');
          if (body.assignedTo !== undefined && body.assignedTo !== '' && String(body.assignedTo) !== uid) {
            return res.status(403).json({ success: false, message: 'Forbidden: RM cannot assign customer to another user.' });
          }
          if (body.actionedBy !== undefined && body.actionedBy !== '' && String(body.actionedBy) !== uid) {
            return res.status(403).json({ success: false, message: 'Forbidden: RM cannot spoof actionedBy.' });
          }
        }
      } else if (body.mobile !== undefined) {
        const m10 = String(body.mobile || '').replace(/\D/g, '').slice(-10);
        if (!/^[6-9]\d{9}$/.test(m10)) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).' });
        }
        const prev10 = String(existingCust.mobile || '').replace(/\D/g, '').slice(-10);
        if (m10 !== prev10) {
          const dup = await customerModel.checkMobile(m10, existingCust);
          if (dup?.exists) {
            return res.status(409).json({
              success: false,
              message: `Mobile number already exists in ${dup.location || 'database'} (${dup.name || dup.id}).`
            });
          }
        }
      }

      const rawPan = body.panNumber ?? body.pan;
      const pan = rawPan !== undefined && rawPan !== null ? String(rawPan).trim().toUpperCase() : '';
      if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
        return res.status(400).json({ success: false, message: 'Invalid PAN Card Number format (expected e.g. ABCDE1234F).' });
      }
      if (isEditorRole && body.assignedTo) {
        const { query } = require('../config/db');
        const uRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [String(body.assignedTo).trim()]);
        if (uRows?.[0] && String(uRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
          return res.status(400).json({
            success: false,
            message: `Cannot assign customer to Inactive employee ${uRows[0].name || body.assignedTo}.`
          });
        }
      }
      const updatePayload = rawPan !== undefined ? { ...body, panNumber: pan || null } : body;
      const customer = await customerModel.update(req.params.id, updatePayload);
      if (!customer) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      if (customer.id) {
        emitScoped(getCustomerScope(customer), 'customer:updated', customer);
      }
      return res.json({ success: true, message: 'Customer updated successfully', data: customer });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      const existing = await customerModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      await customerModel.delete(req.params.id);
      const deletedBy = req.user?.id || 'admin';
      const deletedByName = req.user?.name || 'Admin';
      const deletedAt = new Date().toISOString();
      console.info(`[Audit] Customer ${req.params.id} deleted by ${deletedBy} (${deletedByName}) at ${deletedAt}`);
      emitScoped(getCustomerScope(existing), 'customer:deleted', { id: req.params.id, deletedBy, deletedByName, deletedAt });
      return res.json({ success: true, message: 'Customer deleted successfully', deletedBy, deletedByName, deletedAt });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async addDocument(req, res) {
    try {
      const existingCust = await customerModel.getById(req.params.id);
      if (!existingCust) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (!isGlobalRole) {
        const allowed = await canAccessCustomerRecord(req.user, existingCust);
        if (!allowed) {
          return res.status(403).json({ success: false, message: 'Forbidden: you do not have access to this customer record.' });
        }
      }
      const resolvedDbId = existingCust.databaseId || (!String(existingCust.id || '').startsWith('RA-CUST-') ? existingCust.id : null);
      const doc = await customerModel.addDocument(req.params.id, req.body || {}, resolvedDbId, req.file || null);
      await notificationModel.deleteByEntity('missing_docs', req.params.id);
      if (doc?.customerId && doc.customerId !== req.params.id) {
        await notificationModel.deleteByEntity('missing_docs', doc.customerId);
      }
      emitScoped(getCustomerScope(existingCust), 'customer:doc_added', { customerId: req.params.id, document: doc });
      return res.status(201).json({ success: true, message: 'Document saved successfully', data: doc });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async getDocumentFile(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      if (!['admin', 'ops', 'operations', 'manager'].includes(callerRole)) {
        const customer = await customerModel.getById(req.params.id);
        if (!customer) {
          return res.status(404).json({ success: false, message: 'Customer not found' });
        }
        const allowed = await canAccessCustomerRecord(req.user, customer);
        if (!allowed) {
          return res.status(403).json({ success: false, message: 'Forbidden: you do not have permission to download this document.' });
        }
      }
      const doc = await customerModel.getDocumentBinary(req.params.id, req.params.docId);
      if (!doc || !doc.fileData) {
        return res.status(404).json({ success: false, message: 'Binary document file not found' });
      }
      const safeName = String(doc.name || 'document').replace(/[\r\n"]/g, '_');
      const rawMime = String(doc.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      const canInline = req.query.download !== '1' && SAFE_INLINE_MIMES.has(rawMime);
      const disposition = canInline ? 'inline' : 'attachment';
      const servedMime = SAFE_INLINE_MIMES.has(rawMime) ? rawMime : 'application/octet-stream';
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Type', servedMime);
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('Content-Length', doc.fileData.length);
      const actionLabel = req.query.download === '1' ? 'DOWNLOAD' : 'VIEW';
      console.info(JSON.stringify({
        audit: 'DOCUMENT_ACCESS',
        scope: 'customer',
        action: actionLabel,
        userId: req.user?.id || null,
        role: req.user?.role || null,
        customerId: req.params.id,
        documentId: req.params.docId,
        fileName: safeName,
        timestamp: new Date().toISOString()
      }));
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(doc.fileData);
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async deleteDocument(req, res) {
    try {
      await customerModel.deleteDocument(req.params.id, req.params.docId);
      emitScoped({ roles: CUST_GLOBAL_ROLES, userIds: [req.user?.id].filter(Boolean) }, 'customer:doc_deleted', { customerId: req.params.id, docId: req.params.docId });
      return res.json({ success: true, message: 'Document deleted successfully' });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async addService(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      const existingCust = await customerModel.getById(req.params.id);
      if (!existingCust) {
        return res.status(404).json({ success: false, message: 'Customer not found' });
      }
      if (!isGlobalRole) {
        const allowed = await canAccessCustomerRecord(req.user, existingCust);
        if (!allowed) {
          return res.status(403).json({ success: false, message: 'Forbidden: you do not have access to this customer record.' });
        }
      }
      const servicePayload = {
        ...(req.body || {}),
        databaseId: existingCust.databaseId || (!String(existingCust.id || '').startsWith('RA-CUST-') ? existingCust.id : null),
        createdBy: req.user?.id || '',
        createdByName: req.user?.name || ''
      };
      const service = await customerModel.addService(req.params.id, servicePayload, servicePayload.databaseId);
      emitScoped(getCustomerScope(existingCust), 'customer:service_added', { customerId: req.params.id, service });
      return res.status(201).json({ success: true, message: 'Service added successfully', data: service });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async updateService(req, res) {
    try {
      const service = await customerModel.updateService(req.params.id, req.params.serviceId, req.body);
      if (!service) {
        return res.status(404).json({ success: false, message: 'Service record not found' });
      }
      emitScoped({ roles: CUST_GLOBAL_ROLES, userIds: [req.user?.id].filter(Boolean) }, 'customer:service_updated', { customerId: req.params.id, service });
      return res.json({ success: true, message: 'Service updated successfully', data: service });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async deleteService(req, res) {
    try {
      await customerModel.deleteService(req.params.id, req.params.serviceId);
      emitScoped({ roles: CUST_GLOBAL_ROLES, userIds: [req.user?.id].filter(Boolean) }, 'customer:service_deleted', { customerId: req.params.id, serviceId: req.params.serviceId });
      return res.json({ success: true, message: 'Service deleted successfully' });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  }
};

customerController.canAccessCustomerRecord = canAccessCustomerRecord;
module.exports = customerController;
