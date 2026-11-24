jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('../src/utils/errorLogger', () => ({
  logError: jest.fn(async () => {}),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BOOT_CRASH_COUNT_KEY,
  BOOT_IN_PROGRESS_KEY,
  MODEL_LOAD_IN_PROGRESS_KEY,
  SUPPRESS_AUTOLOAD_KEY,
  checkAndMarkBootStart,
  clearBootInProgress,
  clearModelLoadInProgress,
  isModelAutoloadSuppressed,
  markModelLoadInProgress,
} from '../src/services/safeBootService';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('checkAndMarkBootStart', () => {
  it('marks boot_in_progress on a clean launch', async () => {
    const r = await checkAndMarkBootStart();
    expect(r).toEqual({ offerSafeMode: false, priorModelLoadCrash: false });
    expect(await AsyncStorage.getItem(BOOT_IN_PROGRESS_KEY)).toBe('true');
    expect(await isModelAutoloadSuppressed()).toBe(false);
  });

  it('clears sticky boot_in_progress without Safe Mode on first occurrence', async () => {
    await AsyncStorage.setItem(BOOT_IN_PROGRESS_KEY, 'true');
    const r = await checkAndMarkBootStart();
    expect(r.offerSafeMode).toBe(false);
    expect(r.priorModelLoadCrash).toBe(false);
    expect(await AsyncStorage.getItem(BOOT_CRASH_COUNT_KEY)).toBe('1');
    expect(await AsyncStorage.getItem(BOOT_IN_PROGRESS_KEY)).toBe('true');
  });

  it('triggers Safe Mode and suppresses autoload after 2 consecutive unclean boots', async () => {
    await AsyncStorage.setItem(BOOT_IN_PROGRESS_KEY, 'true');
    const first = await checkAndMarkBootStart();
    expect(first.offerSafeMode).toBe(false);
    expect(await isModelAutoloadSuppressed()).toBe(false);

    const second = await checkAndMarkBootStart();
    expect(second).toEqual({ offerSafeMode: true, priorModelLoadCrash: false });
    expect(await AsyncStorage.getItem(BOOT_CRASH_COUNT_KEY)).toBeNull();
    expect(await isModelAutoloadSuppressed()).toBe(true);
  });

  it('resets consecutive boot crash count when clearBootInProgress runs', async () => {
    await AsyncStorage.setItem(BOOT_IN_PROGRESS_KEY, 'true');
    await checkAndMarkBootStart();
    expect(await AsyncStorage.getItem(BOOT_CRASH_COUNT_KEY)).toBe('1');

    await clearBootInProgress();
    expect(await AsyncStorage.getItem(BOOT_CRASH_COUNT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BOOT_IN_PROGRESS_KEY)).toBeNull();
  });

  it('offers Safe Mode immediately when model_load_in_progress was left set', async () => {
    await AsyncStorage.setItem(MODEL_LOAD_IN_PROGRESS_KEY, 'true');
    const r = await checkAndMarkBootStart();
    expect(r.offerSafeMode).toBe(true);
    expect(r.priorModelLoadCrash).toBe(true);
    expect(await AsyncStorage.getItem(MODEL_LOAD_IN_PROGRESS_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(SUPPRESS_AUTOLOAD_KEY)).toBe('true');
    expect(await isModelAutoloadSuppressed()).toBe(true);
  });

  it('prefers model-load crash over sticky boot flag', async () => {
    await AsyncStorage.setItem(BOOT_IN_PROGRESS_KEY, 'true');
    await AsyncStorage.setItem(MODEL_LOAD_IN_PROGRESS_KEY, 'true');
    const r = await checkAndMarkBootStart();
    expect(r.offerSafeMode).toBe(true);
    expect(r.priorModelLoadCrash).toBe(true);
    expect(await isModelAutoloadSuppressed()).toBe(true);
  });
});

describe('mark/clear model_load_in_progress', () => {
  it('sets and clears the load flag', async () => {
    await markModelLoadInProgress();
    expect(await AsyncStorage.getItem(MODEL_LOAD_IN_PROGRESS_KEY)).toBe('true');
    await clearModelLoadInProgress();
    expect(await AsyncStorage.getItem(MODEL_LOAD_IN_PROGRESS_KEY)).toBeNull();
  });
});
