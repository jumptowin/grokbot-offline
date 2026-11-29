import {proposeUpdate} from '../propose';
import {validateConfig} from '../declarative';

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(),
  getItem: jest.fn(),
}));

describe('update chat', () => {
  it('turns a voice request into a guarded speed change', () => {
    const proposal = proposeUpdate('hacé la voz más rápida');
    expect(proposal.tier).toBe(1);
    if (proposal.tier === 1) {
      expect(proposal.patch.voiceSpeed).toBe(1.3);
    }
  });

  it('rejects a non-positive voice speed', () => {
    expect(() => validateConfig({voiceSpeed: 0})).toThrow(/velocidad/);
  });
});
