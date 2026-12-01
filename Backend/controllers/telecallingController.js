const callModel = require('../models/callModel');
const { emitEvent } = require('../socket/socketHandler');

const telecallingController = {
  async getAllCalls(req, res) {
    try {
      const calls = await callModel.getAll(req.user?.id, req.user?.role);
      return res.json({ success: true, count: calls.length, data: calls });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async logCall(req, res) {
    try {
      const call = await callModel.create(req.body);
      emitEvent('call:logged', call);
      return res.status(201).json({ success: true, message: 'Call logged successfully', data: call });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = telecallingController;
