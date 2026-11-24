jest.mock('llama.rn', () => ({
  getBackendDevicesInfo: jest.fn(),
}));

import { Platform } from 'react-native';
import { getBackendDevicesInfo } from 'llama.rn';
import {
  clearAccelerationCache,
  getAccelerationConfig,
  isAdreno730Device,
  isSnapdragon8SeriesSoc,
  isUnsupportedHexagonSoc,
} from '../src/services/accelerationCapabilityService';

const mockedGetBackendDevicesInfo =
  getBackendDevicesInfo as jest.MockedFunction<typeof getBackendDevicesInfo>;

describe('accelerationCapabilityService SoC & Hexagon v69 guards', () => {
  const originalOS = Platform.OS;
  const originalConstants = Platform.constants;

  beforeEach(() => {
    clearAccelerationCache();
    mockedGetBackendDevicesInfo.mockReset();
    (Platform as any).OS = 'android';
    (Platform as any).constants = {};
  });

  afterAll(() => {
    (Platform as any).OS = originalOS;
    (Platform as any).constants = originalConstants;
  });

  it('matches letter-suffixed Snapdragon 8-series SoC IDs', () => {
    expect(isSnapdragon8SeriesSoc('SM8850P')).toBe(true);
    expect(isSnapdragon8SeriesSoc('SM8750P')).toBe(true);
    expect(isSnapdragon8SeriesSoc('SM8650')).toBe(true);
    expect(isSnapdragon8SeriesSoc('QTI SM8850P')).toBe(true);
    expect(isSnapdragon8SeriesSoc('Snapdragon 8 Elite')).toBe(true);
    expect(isSnapdragon8SeriesSoc('MT6991')).toBe(false);
  });

  it('detects unsupported Hexagon v69 / SM8450 targets and Adreno 730', () => {
    expect(isUnsupportedHexagonSoc({ socModel: 'SM8450' })).toBe(true);
    expect(isUnsupportedHexagonSoc({ socModel: 'SM8450-AC' })).toBe(true);
    expect(isUnsupportedHexagonSoc({ hardware: 'taro' })).toBe(true);
    expect(
      isUnsupportedHexagonSoc({
        devices: [{ deviceName: 'OpenCL Adreno(TM) 730', backend: 'opencl' }],
      }),
    ).toBe(true);
    expect(
      isUnsupportedHexagonSoc({
        devices: [{ deviceName: 'HTP0', description: 'Hexagon v69', backend: 'hexagon' }],
      }),
    ).toBe(true);
    expect(
      isAdreno730Device([{ deviceName: 'Adreno(TM) 730' }]),
    ).toBe(true);

    // Newer SoCs (8 Gen 2+ / SM8850P / v73+) stay enabled
    expect(
      isUnsupportedHexagonSoc({
        socModel: 'SM8850P',
        hardware: 'sun',
        devices: [{ deviceName: 'HTP0', description: 'Hexagon v79', backend: 'hexagon' }],
      }),
    ).toBe(false);
    expect(
      isUnsupportedHexagonSoc({
        socModel: 'SM8550',
        hardware: 'kalama',
        devices: [{ deviceName: 'HTP0', description: 'Hexagon v73', backend: 'hexagon' }],
      }),
    ).toBe(false);
  });

  it('skips Hexagon HTP on SM8450 / Hexagon v69 and falls back safely to OpenCL/CPU', async () => {
    (Platform as any).constants = { SocModel: 'SM8450', Hardware: 'taro' };
    mockedGetBackendDevicesInfo.mockResolvedValue([
      {
        deviceName: 'HTP0',
        backend: 'hexagon',
        description: 'Hexagon v69',
        type: 'accel',
        supportsEmbedding: false,
        supportsOpOffload: true,
        metadata: {},
        maxMemorySize: 0,
      } as any,
      {
        deviceName: 'Adreno(TM) 730',
        backend: 'opencl',
        description: 'QUALCOMM Adreno(TM) 730',
        type: 'gpu',
        supportsEmbedding: false,
        supportsOpOffload: true,
        metadata: {},
        maxMemorySize: 0,
      } as any,
    ]);

    const cfg = await getAccelerationConfig();
    expect(cfg.hasHTP).toBe(false);
    expect(cfg.preferredDevices).toBeUndefined();
    expect(cfg.hasOpenCL).toBe(true);
    expect(cfg.isAdreno730).toBe(true);
    expect(cfg.hexagonSkippedReason).toMatch(/SM8450|v69/i);
    expect(cfg.suggestedMaxGpuLayers).toBe(99);
  });

  it('keeps HTP0 enabled on SM8550+ / SM8850P devices', async () => {
    (Platform as any).constants = { SocModel: 'SM8850P' };
    mockedGetBackendDevicesInfo.mockResolvedValue([
      {
        deviceName: 'HTP0',
        backend: 'hexagon',
        description: 'Hexagon v79',
        type: 'accel',
        supportsEmbedding: false,
        supportsOpOffload: true,
        metadata: {},
        maxMemorySize: 0,
      } as any,
    ]);

    const cfg = await getAccelerationConfig();
    expect(cfg.hasHTP).toBe(true);
    expect(cfg.preferredDevices).toEqual(['HTP0']);
    expect(cfg.hexagonSkippedReason).toBeUndefined();
    expect(cfg.suggestedMaxGpuLayers).toBe(99);
  });
});
