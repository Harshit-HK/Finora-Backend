import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';

/**
 * Privacy-safe allowlist of feature usage keys.
 * NEVER accept arbitrary user text, amounts, descriptions, or account identifiers.
 */
const ALLOWED_FEATURE_KEYS = new Set([
  'page:overview',
  'page:income',
  'page:expenses',
  'page:savings',
  'page:stocks',
  'page:etfs',
  'page:sips',
  'page:reports',
  'page:settings',
  'page:dev_analytics',
  'action:open_category_modal',
  'action:create_category',
  'action:create_income',
  'action:create_expense',
  'action:create_budget',
  'action:create_allocation',
  'action:create_stock_trade',
  'action:create_investment',
  'theme:surface_bento_glass',
  'theme:surface_clay',
  'theme:surface_clean',
  'theme:mode_dark',
  'theme:mode_light',
  'chart:donut_assets',
  'chart:donut_expenses',
]);

export async function trackFeatureEvent(req, res) {
  const featureKey =
    typeof req.body?.featureKey === 'string' ? req.body.featureKey.trim() : '';
  if (!ALLOWED_FEATURE_KEYS.has(featureKey)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Unsupported analytics feature key.');
  }

  const surface =
    req.body?.surface === 'bento-glass' ||
    req.body?.surface === 'clay' ||
    req.body?.surface === 'clean'
      ? req.body.surface
      : null;

  const mode =
    req.body?.mode === 'dark' || req.body?.mode === 'light' ? req.body.mode : null;

  const day = new Date().toISOString().slice(0, 10);
  await repository.recordFeatureEvent({ featureKey, surface, mode, day });
  return sendOk(res, { recorded: true }, 202);
}

export async function getDeveloperAnalyticsSummary(req, res) {
  const summary = await repository.getFeatureAnalyticsSummary();
  return sendOk(res, summary);
}
