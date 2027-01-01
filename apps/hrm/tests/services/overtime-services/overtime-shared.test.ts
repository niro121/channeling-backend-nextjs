import { describe, expect, it } from 'vitest';
import {
  isOvertimePending,
  parseOvertimeDecisionPayload,
  statusForOvertimeDecision
} from '@/services/overtime-services/overtime-shared';

describe('statusForOvertimeDecision', () => {
  it('maps approve / reject / cancel', () => {
    expect(statusForOvertimeDecision('approve')).toBe('approved');
    expect(statusForOvertimeDecision('reject')).toBe('rejected');
    expect(statusForOvertimeDecision('cancel')).toBe('cancelled');
  });
});

describe('parseOvertimeDecisionPayload', () => {
  it('accepts approve without a comment', () => {
    const result = parseOvertimeDecisionPayload({ decision: 'approve' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.nextStatus).toBe('approved');
    expect(result.data.decisionComment).toBeNull();
  });

  it('requires a comment for reject', () => {
    const result = parseOvertimeDecisionPayload({ decision: 'reject' });
    expect(result.success).toBe(false);
  });

  it('accepts reject with a comment', () => {
    const result = parseOvertimeDecisionPayload({
      decision: 'reject',
      decisionComment: ' Outside roster window '
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.nextStatus).toBe('rejected');
    expect(result.data.decisionComment).toBe('Outside roster window');
  });
});

describe('isOvertimePending', () => {
  it('treats missing status as pending', () => {
    expect(isOvertimePending(undefined)).toBe(true);
    expect(isOvertimePending(null)).toBe(true);
    expect(isOvertimePending('pending')).toBe(true);
  });

  it('locks terminal statuses', () => {
    expect(isOvertimePending('approved')).toBe(false);
    expect(isOvertimePending('rejected')).toBe(false);
    expect(isOvertimePending('cancelled')).toBe(false);
  });
});
