import { AppError } from '../utils/AppError.js';

/**
 * Validates req.body, req.params, and/or req.query against Zod schemas.
 * Unknown properties are stripped by Zod defaults to block mass-assignment attacks.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const errors = {};

    for (const target of ['body', 'params', 'query']) {
      if (!schemas[target]) continue;
      const result = schemas[target].safeParse(req[target]);
      if (!result.success) {
        errors[target] = result.error.flatten().fieldErrors;
      } else {
        req[target] = result.data;
      }
    }

    if (Object.keys(errors).length > 0) {
      const messages = [];
      for (const targetErrors of Object.values(errors)) {
        for (const [field, fieldMsgs] of Object.entries(targetErrors)) {
          if (Array.isArray(fieldMsgs) && fieldMsgs.length > 0) {
            messages.push(
              fieldMsgs[0].toLowerCase().includes(field.toLowerCase())
                ? fieldMsgs[0]
                : `${field}: ${fieldMsgs[0]}`
            );
          }
        }
      }
      const readableMessage = messages.length > 0 ? messages.join('. ') : 'Validation failed';
      return next(new AppError(readableMessage, 400, 'VALIDATION_ERROR', errors));
    }

    return next();
  };
}
