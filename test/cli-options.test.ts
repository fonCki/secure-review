import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from 'commander';
import {
  parseMaxCostUsd,
  parseMaxIterations,
  parseMaxWallTimeMinutes,
  parseRunNumber,
  resolveExistingPath,
} from '../src/cli.js';

describe('parseMaxIterations', () => {
  it.each([
    ['5', 5],
    ['1', 1],
    ['10', 10],
  ])('parses %s', (raw, expected) => {
    expect(parseMaxIterations(raw)).toBe(expected);
  });

  it.each(['abc', '0', '-1', '11', '1.5', '', 'NaN'])('rejects %s', (raw) => {
    expect(() => parseMaxIterations(raw)).toThrow(InvalidArgumentError);
  });
});

describe('parseMaxCostUsd', () => {
  it.each([
    ['0', 0],
    ['0.01', 0.01],
    ['5', 5],
  ])('parses %s', (raw, expected) => {
    expect(parseMaxCostUsd(raw)).toBe(expected);
  });

  it.each(['abc', '-1', '', 'NaN', 'Infinity'])('rejects %s', (raw) => {
    expect(() => parseMaxCostUsd(raw)).toThrow(InvalidArgumentError);
  });
});

describe('parseMaxWallTimeMinutes', () => {
  it.each([
    ['0.5', 0.5],
    ['30', 30],
    ['90', 90],
  ])('parses %s', (raw, expected) => {
    expect(parseMaxWallTimeMinutes(raw)).toBe(expected);
  });

  it.each(['abc', '0', '-1', '', 'NaN', 'Infinity'])('rejects %s', (raw) => {
    expect(() => parseMaxWallTimeMinutes(raw)).toThrow(InvalidArgumentError);
  });
});

describe('parseRunNumber', () => {
  it.each([
    ['1', 1],
    ['12', 12],
  ])('parses %s', (raw, expected) => {
    expect(parseRunNumber(raw)).toBe(expected);
  });

  // 'abc' used to end up as `"run": null` in the evidence JSON.
  it.each(['abc', '0', '-1', '1.5', '', 'NaN'])('rejects %s', (raw) => {
    expect(() => parseRunNumber(raw)).toThrow(InvalidArgumentError);
  });
});

describe('resolveExistingPath', () => {
  it('returns the absolute path of something that exists', () => {
    expect(resolveExistingPath('.')).toBe(process.cwd());
  });

  it('fails with a plain message when the path does not exist', () => {
    expect(() => resolveExistingPath('./no-such-dir-xyz')).toThrow(/^Path not found: .*no-such-dir-xyz$/);
  });
});
