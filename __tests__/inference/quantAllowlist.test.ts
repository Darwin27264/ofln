jest.mock('llama.rn', () => ({
  loadLlamaModelInfo: jest.fn(),
}));

import {
  detectQuantFromFilename,
  isQuantAllowedForAndroidAccel,
} from '../../src/services/modelInfoService';
import { isLowBitInefficientQuant } from '../../src/utils/modelUtils';

describe('isQuantAllowedForAndroidAccel', () => {
  it('allows only Q4_0 and Q6_K', () => {
    expect(isQuantAllowedForAndroidAccel('Q4_0')).toBe(true);
    expect(isQuantAllowedForAndroidAccel('q6_k')).toBe(true);
    expect(isQuantAllowedForAndroidAccel('Q4_K_M')).toBe(false);
    expect(isQuantAllowedForAndroidAccel('Q8_0')).toBe(false);
    expect(isQuantAllowedForAndroidAccel(null)).toBe(false);
    expect(isQuantAllowedForAndroidAccel(undefined)).toBe(false);
  });
});

describe('detectQuantFromFilename', () => {
  it('prefers K-quant suffixes before bare _K', () => {
    expect(detectQuantFromFilename('model-Q4_K_M.gguf')).toBe('Q4_K_M');
    expect(detectQuantFromFilename('model-q6_k.gguf')).toBe('Q6_K');
    expect(detectQuantFromFilename('model-Q4_0.gguf')).toBe('Q4_0');
  });
});

describe('isLowBitInefficientQuant', () => {
  it('flags Q2_K and IQ1/IQ2 low-bit quants', () => {
    expect(isLowBitInefficientQuant('Q2_K')).toBe(true);
    expect(isLowBitInefficientQuant('IQ2_XS')).toBe(true);
    expect(isLowBitInefficientQuant('model-Q2_K.gguf')).toBe(true);
  });

  it('does not flag Q4_0, Q4_K_M, or Q6_K', () => {
    expect(isLowBitInefficientQuant('Q4_0')).toBe(false);
    expect(isLowBitInefficientQuant('Q4_K_M')).toBe(false);
    expect(isLowBitInefficientQuant('Q6_K')).toBe(false);
    expect(isLowBitInefficientQuant('Qwen3.5-2B-Q4_0.gguf')).toBe(false);
    expect(isLowBitInefficientQuant(null)).toBe(false);
  });
});
