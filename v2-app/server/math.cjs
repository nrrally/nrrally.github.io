'use strict';

const { rational, parsePoints, addPoints, multiplyPoints, roundPoints, formatPoints } =
  require('../../assets/engine.js');

const TICKS_PER_SECOND = 1000000n;

function parseDuration(value, options = {}) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new Error('Time must be text in M:SS or H:MM:SS format.');
  const text = value.trim();
  const sign = text.startsWith('-') ? -1n : 1n;
  if (sign < 0n && !options.signed) throw new Error('A stage time cannot be negative.');
  const unsigned = sign < 0n ? text.slice(1) : text;
  const parts = unsigned.split(':');
  if (parts.length !== 2 && parts.length !== 3) throw new Error('Use M:SS or H:MM:SS.');
  if (!/^\d{1,9}$/.test(parts[0])) throw new Error('The minutes or hours are invalid.');
  if (parts.length === 3 && (!/^\d{2}$/.test(parts[1]) || Number(parts[1]) >= 60)) {
    throw new Error('Minutes must be between 00 and 59 in H:MM:SS.');
  }
  const seconds = /^(\d{2})(?:\.(\d{1,6}))?$/.exec(parts[parts.length - 1]);
  if (!seconds || Number(seconds[1]) >= 60) throw new Error('Seconds must be between 00 and 59, with at most six decimal places.');
  const whole = parts.length === 3
    ? BigInt(parts[0]) * 3600n + BigInt(parts[1]) * 60n + BigInt(seconds[1])
    : BigInt(parts[0]) * 60n + BigInt(seconds[1]);
  return sign * (whole * TICKS_PER_SECOND + BigInt((seconds[2] || '').padEnd(6, '0')));
}

function formatDuration(value) {
  if (value === null || value === undefined) return null;
  let ticks = BigInt(value);
  const sign = ticks < 0n ? '-' : '';
  if (ticks < 0n) ticks = -ticks;
  const whole = ticks / TICKS_PER_SECOND;
  const fraction = String(ticks % TICKS_PER_SECOND).padStart(6, '0').replace(/0+$/, '');
  const hours = whole / 3600n;
  const minutes = whole % 3600n / 60n;
  const seconds = String(whole % 60n).padStart(2, '0');
  const main = hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
  return `${sign}${main}${fraction ? '.' + fraction : ''}`;
}

module.exports = {
  TICKS_PER_SECOND, parseDuration, formatDuration,
  rational, parsePoints, addPoints, multiplyPoints, roundPoints, formatPoints
};
