import {proposeUpdate} from '../propose';
import {parseReleaseNotes} from '../github';
import {validateConfig} from '../declarative';

jest.mock('react-native-keychain', () => ({
  setGenericPassword: jest.fn(),
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));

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

  it('reads versionCode and sha256 from release notes', () => {
    const parsed = parseReleaseNotes('versionCode: 162\nsha256: ' + 'ab'.repeat(32));
    expect(parsed.versionCode).toBe(162);
    expect(parsed.sha256).toHaveLength(64);
  });

  it('rejects a voice speed outside the allowed range', () => {
    expect(() => validateConfig({voiceSpeed: 9})).toThrow(/velocidad/);
  });
});
