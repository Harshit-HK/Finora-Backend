import { repository } from '../db/repository.js';
import { sendOk } from '../utils/errors.js';

export function getHealth(req, res) {
  return sendOk(res, {
    status: 'ok',
    service: 'finora-api',
    version: '0.1.0',
    dbClient: repository.clientType,
  });
}
