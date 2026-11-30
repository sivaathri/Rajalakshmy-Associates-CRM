const { query } = require('../config/db');

const customerModel = {
  async getAll(userId, userRole, userName) {
    let customers;
    let newDbRecords = [];
    let oldDbRecords = [];

    const isStaff = userId && userRole !== 'Admin' && userRole !== 'Ops';
    if (isStaff) {
      if (userRole === 'RM') {
        customers = await query(
          `SELECT * FROM customers 
           WHERE assignedTo = ? OR ((assignedTo IS NULL OR assignedTo = '' OR assignedTo = ?) AND (callingStatus = 'Pending' OR callingStatus IS NULL)) OR callingStatus IN ('Not Attend', 'No Need') 
           ORDER BY createdAt DESC`,
          [userId, userId]
        );
        newDbRecords = await query(`SELECT * FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC`, [userId]).catch(() => []);
        oldDbRecords = await query(`SELECT * FROM old_database WHERE assignedTo = ? OR submittedBy = ? ORDER BY createdAt DESC`, [userId, userId]).catch(() => []);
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
    const documents = await query(`SELECT * FROM customer_documents ORDER BY createdAt ASC`);
    const services = await query(`SELECT * FROM customer_services ORDER BY createdAt ASC`);

    const docMap = {};
    for (const d of documents) {
      if (!docMap[d.customerId]) docMap[d.customerId] = [];
      docMap[d.customerId].push(d);
    }

    const srvMap = {};
    for (const s of services) {
      if (!srvMap[s.customerId]) srvMap[s.customerId] = [];
      srvMap[s.customerId].push(s);
    }

    // Merge records uniquely by id/mobile
    const recordMap = new Map();
    for (const c of customers) {
      recordMap.set(c.id, {
        ...c,
        isCustomer: Boolean(c.isCustomer),
        documents: docMap[c.id] || [],
        services: srvMap[c.id] || []
      });
    }

    // Include new_database records
    for (const n of newDbRecords) {
      if (!recordMap.has(n.id)) {
        recordMap.set(n.id, {
          ...n,
          databaseType: 'new',
          isCustomer: Boolean(n.isCustomer),
          documents: docMap[n.id] || [],
          services: srvMap[n.id] || []
        });
      }
    }

    // Include old_database records
    for (const o of oldDbRecords) {
      if (!recordMap.has(o.id)) {
        recordMap.set(o.id, {
          ...o,
          databaseType: 'old',
          isCustomer: Boolean(o.isCustomer),
          documents: docMap[o.id] || [],
          services: srvMap[o.id] || []
        });
      }
    }

    return Array.from(recordMap.values());
  },

  async getById(id) {
    let rows = await query(`SELECT * FROM customers WHERE id = ? OR customerId = ? LIMIT 1`, [id, id]);
    if (!rows || rows.length === 0) {
      rows = await query(`SELECT * FROM new_database WHERE id = ? LIMIT 1`, [id]);
    }
    if (!rows || rows.length === 0) {
      rows = await query(`SELECT * FROM old_database WHERE id = ? OR customerId = ? LIMIT 1`, [id, id]);
    }
    if (!rows || !rows[0]) return null;
    const c = rows[0];
    const documents = await query(`SELECT * FROM customer_documents WHERE customerId = ?`, [c.id]).catch(() => []);
    const services = await query(`SELECT * FROM customer_services WHERE customerId = ?`, [c.id]).catch(() => []);
    return {
      ...c,
      isCustomer: Boolean(c.isCustomer),
      documents: documents || [],
      services: services || []
    };
  },

  async getNextCustomerId() {
    const rows = await query(`SELECT id, customerId FROM customers WHERE customerId LIKE 'RA-CUST-%' OR id LIKE 'RA-CUST-%'`);
    let maxNum = 0;
    rows.forEach(r => {
      const match = (r.customerId || r.id || '').match(/RA-CUST-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    return `RA-CUST-${maxNum + 1}`;
  },

  async create(c) {
    const nextId = c.customerId || (await this.getNextCustomerId());
    const id = c.id || nextId;
    const custType = (c.customerType === 'unknown') ? 'unknown' : 'known';
    const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';
    const isNewDb = c.databaseType === 'new';
    const resolvedDbTable = isNewDb ? 'new_database' : 'old_database';

    // 1. Insert into dedicated partition table: new_database or old_database
    try {
      if (isNewDb) {
        await query(
          `INSERT INTO new_database (
            id, name, mobile, business, customerType, contactType,
            source, referenceFrom, location,
            submittedBy, submittedByName, submissionDate, submissionTime
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            name = VALUES(name),
            business = VALUES(business),
            customerType = VALUES(customerType),
            contactType = VALUES(contactType),
            source = VALUES(source),
            referenceFrom = VALUES(referenceFrom),
            location = VALUES(location),
            updatedAt = CURRENT_TIMESTAMP`,
          [
            id,
            c.name,
            c.mobile,
            c.business || null,
            custType,
            contactTypeLabel,
            c.source || 'Database',
            c.referenceFrom || null,
            c.location || c.city || null,
            c.submittedBy || 'EMP005',
            c.submittedByName || 'Murugan Velu',
            c.submissionDate || new Date().toISOString().split('T')[0],
            c.submissionTime || null
          ]
        );
      } else {
        await query(
          `INSERT INTO old_database (
            id, customerId, isCustomer, name, mobile, altMobile, dob, panNumber, business,
            city, state, address, customerType, contactType, databaseType, source, referenceFrom,
            location, submittedBy, submittedByName, submissionDate, submissionTime, assignedTo,
            assignedName, callingStatus, lastCallDate, nextCallDate, remarks, reminderRemark,
            reminderDate, reminderTime
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'old', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            name = VALUES(name),
            business = VALUES(business),
            customerType = VALUES(customerType),
            contactType = VALUES(contactType),
            source = VALUES(source),
            referenceFrom = VALUES(referenceFrom),
            updatedAt = CURRENT_TIMESTAMP`,
          [
            id,
            nextId,
            Boolean(c.isCustomer),
            c.name,
            c.mobile,
            c.altMobile || null,
            c.dob || null,
            c.panNumber || null,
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
            c.submissionDate || new Date().toISOString().split('T')[0],
            c.submissionTime || null,
            c.assignedTo || null,
            c.assignedName || null,
            c.callingStatus || 'Fresh',
            c.lastCallDate || null,
            c.nextCallDate || null,
            c.remarks || null,
            c.reminderRemark || null,
            c.reminderDate || null,
            c.reminderTime || null
          ]
        );
      }
    } catch (err) {
      console.warn(`[Customer Model] Failed to insert into partition table:`, err.message);
    }

    // 2. Insert into unified customers table
    await query(
      `INSERT INTO customers (id, customerId, isCustomer, name, mobile, altMobile, dob, panNumber, business, city, state, address, customerType, databaseType, source, assignedTo, assignedName, callingStatus, lastCallDate, nextCallDate, remarks, reminderRemark, reminderDate, reminderTime, submittedBy, submittedByName, referenceFrom)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         business = VALUES(business),
         customerType = VALUES(customerType),
         source = VALUES(source),
         referenceFrom = VALUES(referenceFrom),
         updatedAt = CURRENT_TIMESTAMP`,
      [
        id,
        nextId,
        Boolean(c.isCustomer),
        c.name,
        c.mobile,
        c.altMobile || null,
        c.dob || null,
        c.panNumber || null,
        c.business || null,
        c.city || null,
        c.state || 'Tamil Nadu',
        c.address || null,
        custType,
        c.databaseType || 'old',
        c.source || null,
        c.assignedTo || null,
        c.assignedName || null,
        c.callingStatus || 'Fresh',
        c.lastCallDate || null,
        c.nextCallDate || null,
        c.remarks || null,
        c.reminderRemark || null,
        c.reminderDate || null,
        c.reminderTime || null,
        c.submittedBy || null,
        c.submittedByName || null,
        c.referenceFrom || null
      ]
    );

    if (Array.isArray(c.documents) && c.documents.length > 0) {
      for (const d of c.documents) {
        await this.addDocument(id, d);
      }
    }

    if (Array.isArray(c.services) && c.services.length > 0) {
      for (const s of c.services) {
        await this.addService(id, s);
      }
    }

    return this.getById(id);
  },

  async update(id, fields) {
    const allowed = [
      'name', 'mobile', 'altMobile', 'dob', 'panNumber', 'business', 'city', 'state',
      'address', 'customerType', 'databaseType', 'source', 'assignedTo', 'assignedName',
      'callingStatus', 'lastCallDate', 'nextCallDate', 'remarks', 'reminderRemark',
      'reminderDate', 'reminderTime', 'isCustomer', 'customerId', 'submittedBy', 'submittedByName', 'referenceFrom'
    ];
    const updates = [];
    const values = [];

    for (const key of Object.keys(fields)) {
      if (allowed.includes(key)) {
        updates.push(`${key} = ?`);
        values.push(fields[key]);
      }
    }

    if (updates.length > 0) {
      values.push(id);
      values.push(id);
      await query(`UPDATE customers SET ${updates.join(', ')} WHERE id = ? OR customerId = ?`, values).catch(() => {});
      await query(`UPDATE old_database SET ${updates.join(', ')} WHERE id = ? OR customerId = ?`, values).catch(() => {});

      const newDbAllowed = ['name', 'mobile', 'business', 'customerType', 'source', 'referenceFrom', 'location'];
      const newUpdates = [];
      const newValues = [];
      for (const k of Object.keys(fields)) {
        if (newDbAllowed.includes(k)) {
          newUpdates.push(`${k} = ?`);
          newValues.push(fields[k]);
        }
      }
      if (newUpdates.length > 0) {
        newValues.push(id);
        await query(`UPDATE new_database SET ${newUpdates.join(', ')} WHERE id = ?`, newValues).catch(() => {});
      }
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM customer_documents WHERE customerId = ?`, [id]);
    await query(`DELETE FROM customer_services WHERE customerId = ?`, [id]);
    await query(`DELETE FROM customers WHERE id = ? OR customerId = ?`, [id, id]);
    await query(`DELETE FROM new_database WHERE id = ? OR customerId = ?`, [id, id]).catch(() => {});
    await query(`DELETE FROM old_database WHERE id = ? OR customerId = ?`, [id, id]).catch(() => {});
    return true;
  },

  async addDocument(customerId, doc) {
    const docId = doc.id || `DOC-${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 900 + 100)}`;
    await query(
      `INSERT INTO customer_documents (id, customerId, category, name, docTitle, size, uploadDate, url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        docId,
        customerId,
        doc.category || 'KYC',
        doc.name || 'document.pdf',
        doc.docTitle || doc.name || 'Document',
        doc.size || '1.2 MB',
        doc.uploadDate || new Date().toISOString().split('T')[0],
        doc.url || null
      ]
    );
    const rows = await query(`SELECT * FROM customer_documents WHERE id = ?`, [docId]);
    return rows[0];
  },

  async deleteDocument(customerId, docId) {
    await query(`DELETE FROM customer_documents WHERE id = ? AND customerId = ?`, [docId, customerId]);
    return true;
  },

  async addService(customerId, service) {
    const serviceId = service.id || `SRV-${Date.now().toString().slice(-4)}`;
    await query(
      `INSERT INTO customer_services (id, customerId, serviceName, details, remarks, createdBy, createdByName)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        serviceId,
        customerId,
        service.serviceName || service.name || 'Financial Service',
        service.details || null,
        service.remarks || null,
        service.createdBy || null,
        service.createdByName || null
      ]
    );
    const rows = await query(`SELECT * FROM customer_services WHERE id = ?`, [serviceId]);
    return rows[0];
  }
};

module.exports = customerModel;
