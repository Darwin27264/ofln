jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/docs',
  exists: jest.fn(async () => false),
  mkdir: jest.fn(async () => undefined),
  copyFile: jest.fn(async () => undefined),
  unlink: jest.fn(async () => undefined),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ensureSamplePersonas,
  getPersonas,
  getPersonasEnsured,
  removePersona,
} from '../src/services/personaService';

describe('personaService cold-start seeding concurrency', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('concurrent Promise.all([getPersonasEnsured(), getPersonasEnsured()]) seeds each default persona only once (6 total)', async () => {
    const [first, second] = await Promise.all([
      getPersonasEnsured(),
      getPersonasEnsured(),
    ]);

    const stored = await getPersonas();
    expect(stored).toHaveLength(6);
    expect(first).toHaveLength(6);
    expect(second).toHaveLength(6);

    const uniqueNames = new Set(stored.map((p) => p.name));
    expect(uniqueNames.size).toBe(6);
    expect(first.map((p) => p.id).sort()).toEqual(
      second.map((p) => p.id).sort(),
    );
  });

  it('overlapping cold-start calls suspended mid-read share one seeding run and do not duplicate', async () => {
    let releaseFirstRead!: () => void;
    const firstReadGate = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });

    const getItemMock = AsyncStorage.getItem as jest.Mock;
    const callsBefore = getItemMock.mock.calls.length;

    getItemMock.mockImplementationOnce(async (key: string) => {
      await firstReadGate;
      return AsyncStorage.getItem(key);
    });

    const p1 = getPersonasEnsured();
    const p2 = getPersonasEnsured();
    const p3 = ensureSamplePersonas();
    const p4 = getPersonasEnsured();

    await Promise.resolve();
    // Only the single shared seeding run should have started reading AsyncStorage so far
    expect(getItemMock.mock.calls.length - callsBefore).toBe(1);
    releaseFirstRead();

    const [a, b, , c] = await Promise.all([p1, p2, p3, p4]);

    const stored = await getPersonas();
    expect(stored).toHaveLength(6);
    expect(a).toHaveLength(6);
    expect(b).toHaveLength(6);
    expect(c).toHaveLength(6);
  });

  it('releases the in-flight lock after completion so later calls still restore missing samples', async () => {
    const initial = await getPersonasEnsured();
    expect(initial).toHaveLength(6);

    await removePersona(initial[0].id);
    expect(await getPersonas()).toHaveLength(5);

    const reseeded = await getPersonasEnsured();
    expect(reseeded).toHaveLength(6);
  });
});
