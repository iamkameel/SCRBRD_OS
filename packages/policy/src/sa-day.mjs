/**
 * An instant moved onto the South African clock (UTC+2 all year), so its
 * getUTC* methods read the SA day, month and year. A bare day, held as UTC
 * midnight, stays the day it is. The scoring package's matchDay() is the same
 * rule for a caller that wants the day as text; this package depends on none.
 * @param {Date} at
 * @returns {Date}
 */
export const onSaClock = (at) => new Date(at.getTime() + 2 * 3600e3);
