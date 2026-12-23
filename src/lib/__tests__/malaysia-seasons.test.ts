import { describe, it, expect } from 'vitest';
import { getActiveMalaysiaSeason } from '../malaysia-seasons';

describe('Malaysia Seasonal Calendar Engine', () => {
  it('detects Christmas in December (1-30 Dec)', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-12-23T10:00:00+08:00'))?.id).toBe('christmas');
    expect(getActiveMalaysiaSeason(new Date('2026-12-01T08:00:00+08:00'))?.id).toBe('christmas');
  });

  it('detects New Year on Dec 31 and Jan 1-3', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-12-31T20:00:00+08:00'))?.id).toBe('new_year');
    expect(getActiveMalaysiaSeason(new Date('2027-01-01T10:00:00+08:00'))?.id).toBe('new_year');
  });

  it('detects Chinese New Year automatically across lunar years', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-02-17T10:00:00+08:00'))?.id).toBe('cny');
    expect(getActiveMalaysiaSeason(new Date('2027-02-06T10:00:00+08:00'))?.id).toBe('cny');
  });

  it('detects Hari Raya Aidilfitri automatically', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-03-20T10:00:00+08:00'))?.id).toBe('raya');
  });

  it('detects Pesta Kaamatan Sabah in late May', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-05-30T10:00:00+08:00'))?.id).toBe('kaamatan');
  });

  it('detects Merdeka & Hari Malaysia', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-08-31T10:00:00+08:00'))?.id).toBe('merdeka');
    expect(getActiveMalaysiaSeason(new Date('2026-09-16T10:00:00+08:00'))?.id).toBe('merdeka');
  });

  it('detects Deepavali automatically', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-11-08T10:00:00+08:00'))?.id).toBe('deepavali');
  });

  it('returns null outside festive seasons', () => {
    expect(getActiveMalaysiaSeason(new Date('2026-07-10T10:00:00+08:00'))).toBeNull();
  });
});
