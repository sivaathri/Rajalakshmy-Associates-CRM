const leadModel = require('../models/leadModel');
const { query } = require('../config/db');
const { emitEvent, emitToUser } = require('../socket/socketHandler');

const leadController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let leads;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        leads = await query(
          `SELECT * FROM assign_leads WHERE assignedToId = ? OR docCollectionAssigneeId = ? OR assignedById = ? OR originalRmId = ? ORDER BY createdAt DESC`,
          [user.id, user.id, user.id, user.id]
        );
      } else {
        leads = await leadModel.getAll();
      }
      return res.json({ success: true, count: leads.length, data: leads });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const lead = await leadModel.getById(req.params.id);
      if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
      return res.json({ success: true, data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const lead = await leadModel.create(req.body);
      emitEvent('lead:created', lead);
      const targetUserId = lead.docCollectionAssigneeId || lead.assignedToId;
      if (targetUserId) {
        emitToUser(targetUserId, 'notification:new', {
          type: 'lead_assign',
          category: 'Assign Lead',
          title: `New Assigned Lead: ${lead.customerName}`,
          message: `${lead.mobile} assigned to you${lead.assignedByName ? ` by ${lead.assignedByName}` : ''}.`,
          link: '/assigned-leads'
        });
      }
      return res.status(201).json({ success: true, message: 'Lead created successfully', data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const lead = await leadModel.update(req.params.id, req.body);
      emitEvent('lead:updated', lead);
      if (lead && lead.assignedToId && req.body.assignedToId) {
        emitToUser(lead.assignedToId, 'notification:new', {
          type: 'lead_assign',
          category: 'Assign Lead',
          title: `Lead Assigned: ${lead.customerName}`,
          message: `${lead.mobile} (${lead.status || 'Assigned'})`,
          link: '/assigned-leads'
        });
      }
      if (lead && lead.docCollectionStatus === 'Documents Collected' && lead.docCollectionAssignedById) {
        emitToUser(lead.docCollectionAssignedById, 'notification:new', {
          type: 'status',
          category: 'Assign Lead',
          title: `Documents Collected: ${lead.customerName}`,
          message: `${lead.docCollectionAssigneeName || 'Assignee'} completed document collection.`,
          link: '/telecalling'
        });
      }
      return res.json({ success: true, message: 'Lead updated successfully', data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await leadModel.delete(req.params.id);
      emitEvent('lead:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Lead deleted successfully' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = leadController;
