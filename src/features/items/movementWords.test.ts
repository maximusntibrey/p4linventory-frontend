import { describe, expect, it } from 'vitest';
import { movementWords } from './ItemSections';

describe('movementWords (contract 1.15.0)', () => {
  it('words the service job part movements', () => {
    expect(movementWords.service_job_issue).toBe('Part issued to a service job');
    expect(movementWords.service_job_return).toBe('Part returned from a service job');
  });
});
