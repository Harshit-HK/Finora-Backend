import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';

const ALLOWED_TYPES = new Set(['income', 'expense', 'asset']);

export async function listCategories(req, res) {
  const type = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : null;
  if (type && !ALLOWED_TYPES.has(type)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid category type filter.');
  }
  const rows = await repository.listCategories({ userId: req.user.id, type });
  return sendOk(res, rows);
}

export async function createCategory(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const type = typeof req.body?.type === 'string' ? req.body.type.trim().toLowerCase() : '';
  const parentId = typeof req.body?.parentId === 'string' && req.body.parentId.trim()
    ? req.body.parentId.trim()
    : null;
  const icon = typeof req.body?.icon === 'string' ? req.body.icon.trim().slice(0, 60) : 'tag';
  const color = typeof req.body?.color === 'string' ? req.body.color.trim().slice(0, 30) : '#22D3EE';

  if (name.length < 1 || name.length > 80) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Category name must be 1–80 characters.');
  }
  if (!ALLOWED_TYPES.has(type)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Type must be income, expense, or asset.');
  }

  const created = await repository.createCategory({
    id: crypto.randomUUID(),
    userId: req.user.id,
    parentId,
    name,
    type,
    icon,
    color,
  });
  return sendOk(res, created, 201);
}

export async function updateCategory(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
  const icon = typeof req.body?.icon === 'string' ? req.body.icon.trim().slice(0, 60) : undefined;
  const color = typeof req.body?.color === 'string' ? req.body.color.trim().slice(0, 30) : undefined;
  const parentId = req.body?.parentId === null
    ? null
    : typeof req.body?.parentId === 'string'
      ? req.body.parentId.trim() || null
      : undefined;

  if (name !== undefined && (name.length < 1 || name.length > 80)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Category name must be 1–80 characters.');
  }

  const updated = await repository.updateCategory({
    id: req.params.id,
    userId: req.user.id,
    name,
    icon,
    color,
    parentId,
  });
  if (!updated) {
    return sendError(res, 404, 'NOT_FOUND', 'Category not found or not editable.');
  }
  return sendOk(res, updated);
}

export async function deleteCategory(req, res) {
  const ok = await repository.softDeleteCategory({
    id: req.params.id,
    userId: req.user.id,
  });
  if (!ok) {
    return sendError(res, 404, 'NOT_FOUND', 'Category not found or cannot be deleted.');
  }
  return sendOk(res, { deleted: true });
}
