import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated, InteractionManager, Text } from 'react-native';
import { LibraryCardEnter } from '../src/components/LibraryCardEnter';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
}));

jest.mock('react-native-vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcons');

jest.mock('@react-native-clipboard/clipboard', () => ({
  setString: jest.fn(),
}));

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/docs',
  exists: jest.fn(async () => false),
  readDir: jest.fn(async () => []),
  readFile: jest.fn(async () => ''),
}));

jest.mock('@react-native-community/blur', () => ({
  BlurView: 'BlurView',
}));

jest.mock('react-native-device-info', () => ({
  __esModule: true,
  default: {
    getTotalMemory: jest.fn(async () => 8 * 1024 ** 3),
    getUsedMemory: jest.fn(async () => 2 * 1024 ** 3),
  },
}));

jest.mock('../src/utils/textEncodingPolyfill', () => ({}));

jest.mock('../src/components/FrostedGlass', () => ({
  FrostedGlass: ({ children }: any) => children,
  SETTINGS_BLOCK: { blurAmount: 16, tintDark: 0.75, tintLight: 0.75 },
}));

jest.mock('../src/components/MessageMarkdown', () => ({
  MessageMarkdown: () => null,
}));

jest.mock('../src/services/ocrService', () => ({
  extractTextFromImage: jest.fn(async () => ''),
}));

jest.mock('../src/services/sourceFetchService', () => ({
  fetchSourceText: jest.fn(async () => ''),
  extractUrlFromText: jest.fn(() => null),
}));

jest.mock('../src/providers/llamaProvider', () => ({
  llamaProvider: {
    isLoaded: jest.fn(() => false),
    loadModel: jest.fn(),
    unloadModel: jest.fn(),
  },
}));

jest.mock('../src/services/aiChatService', () => ({
  streamChat: jest.fn(),
  nativeCompletion: jest.fn(),
}));

jest.mock('../src/services/modelSettingsService', () => ({
  getModelSettings: jest.fn(async () => ({})),
  DEFAULT_SETTINGS: {},
}));

jest.mock('../src/services/shareReceiverService', () => ({
  getSharedPayload: jest.fn(() => new Promise(() => {})),
  closeOverlay: jest.fn(),
  returnProcessedText: jest.fn(),
  openInFullApp: jest.fn(),
}));

jest.mock('../src/services/localModelService', () => ({
  validateLocalModels: jest.fn(async () => []),
}));

jest.mock('../src/services/quickActionsDefaultService', () => ({
  getQuickActionsDefaultModel: jest.fn(async () => null),
}));

jest.mock('../src/services/chatHistoryService', () => ({
  chatHistoryService: {
    init: jest.fn(async () => {}),
    getAllSessions: jest.fn(async () => []),
  },
}));

jest.mock('../src/context/ThemeContext', () => {
  const mockTheme = {
    mode: 'dark',
    colors: {
      background: '#0A0A0A',
      surface: '#141414',
      card: '#1A1A1A',
      overlay: 'rgba(255, 255, 255, 0.1)',
      text: '#FFFFFF',
      textSecondary: '#E5E7EB',
      textTertiary: '#9CA3AF',
      border: '#2A2A2A',
      borderLight: '#1F1F1F',
      primary: '#FFFFFF',
      primaryText: '#000000',
      secondary: '#2A2A2A',
      accent: '#FFC845',
      accentText: '#1A1608',
      success: '#4CAF50',
      warning: '#FF9F0A',
      error: '#FF453A',
      transparent: 'transparent',
      glass: 'rgba(36, 36, 36, 0.75)',
    },
  };
  return {
    ThemeProvider: ({ children }: any) => children,
    useTheme: () => ({ theme: mockTheme, isDark: true }),
  };
});

import { ShareOverlay } from '../src/screens/ShareOverlay';
import { PersonaCard } from '../src/components/PersonaCard';
import type { Persona } from '../src/services/personaService';

describe('Mount animation and rAF unmount cleanup', () => {
  it('LibraryCardEnter cancels pending requestAnimationFrame and avoids starting animation on immediate unmount', () => {
    let rafCallback: FrameRequestCallback | null = null;
    const rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return 3131;
    });
    const cancelRafSpy = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
    const interactionSpy = jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb: any) => {
      if (typeof cb === 'function') cb();
      return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() } as any;
    });
    const parallelSpy = jest.spyOn(Animated, 'parallel');

    try {
      const animatedIds = { current: new Set<string>() };
      let tree: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(
          <LibraryCardEnter itemId="card-1" index={0} animatedIds={animatedIds}>
            <Text>Card</Text>
          </LibraryCardEnter>
        );
      });

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(parallelSpy).not.toHaveBeenCalled();

      act(() => {
        tree!.unmount();
      });

      expect(cancelRafSpy).toHaveBeenCalledWith(3131);

      if (rafCallback) {
        (rafCallback as FrameRequestCallback)(16);
      }
      expect(parallelSpy).not.toHaveBeenCalled();
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      interactionSpy.mockRestore();
      parallelSpy.mockRestore();
    }
  });

  it('ShareOverlay stops its card-entrance Animated.parallel on unmount', () => {
    const origParallel = Animated.parallel;
    const tracked: Array<{ started: boolean; stopped: boolean }> = [];
    const parallelSpy = jest.spyOn(Animated, 'parallel').mockImplementation((anims: any) => {
      const real = origParallel(anims);
      const record = { started: false, stopped: false };
      tracked.push(record);
      return {
        start: (cb?: any) => {
          record.started = true;
          return real.start(cb);
        },
        stop: () => {
          record.stopped = true;
          return real.stop();
        },
        reset: () => real.reset(),
      } as any;
    });

    try {
      let tree: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(<ShareOverlay />);
      });

      expect(tracked.length).toBe(1);
      expect(tracked[0].started).toBe(true);
      expect(tracked[0].stopped).toBe(false);

      act(() => {
        tree!.unmount();
      });

      expect(tracked[0].stopped).toBe(true);
    } finally {
      parallelSpy.mockRestore();
    }
  });

  it('PersonaCard cancels pending InteractionManager and ignores late callback on Window A unmount', () => {
    let interactionCallback: (() => void) | null = null;
    const cancelInteraction = jest.fn();
    const interactionSpy = jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb: any) => {
      interactionCallback = typeof cb === 'function' ? cb : null;
      return { cancel: cancelInteraction, then: jest.fn(), done: jest.fn() } as any;
    });
    const rafSpy = jest.spyOn(global, 'requestAnimationFrame');
    const parallelSpy = jest.spyOn(Animated, 'parallel');

    const persona: Persona = {
      id: 'persona-win-a',
      name: 'Test Persona',
      tagline: 'Helpful',
      createdAt: 1700000000000,
    };

    try {
      const animatedPersonaIds = { current: new Set<string>() };
      let tree: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(
          <PersonaCard
            persona={persona}
            index={0}
            isExpanded={false}
            onToggleExpand={jest.fn()}
            onEdit={jest.fn()}
            onDuplicate={jest.fn()}
            onDelete={jest.fn()}
            isInitialAnimationPhase={true}
            animatedPersonaIds={animatedPersonaIds}
          />
        );
      });

      expect(interactionSpy).toHaveBeenCalledTimes(1);
      expect(rafSpy).not.toHaveBeenCalled();

      act(() => {
        tree!.unmount();
      });

      expect(cancelInteraction).toHaveBeenCalledTimes(1);

      if (interactionCallback) {
        (interactionCallback as () => void)();
      }
      expect(rafSpy).not.toHaveBeenCalled();
      expect(parallelSpy).not.toHaveBeenCalled();
    } finally {
      interactionSpy.mockRestore();
      rafSpy.mockRestore();
      parallelSpy.mockRestore();
    }
  });

  it('PersonaCard cancels pending requestAnimationFrame and avoids starting animation on Window B unmount', () => {
    let rafCallback: FrameRequestCallback | null = null;
    const rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return 4242;
    });
    const cancelRafSpy = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
    const interactionSpy = jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb: any) => {
      if (typeof cb === 'function') cb();
      return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() } as any;
    });
    const parallelSpy = jest.spyOn(Animated, 'parallel');

    const persona: Persona = {
      id: 'persona-win-b',
      name: 'Test Persona',
      tagline: 'Helpful',
      createdAt: 1700000000000,
    };

    try {
      const animatedPersonaIds = { current: new Set<string>() };
      let tree: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(
          <PersonaCard
            persona={persona}
            index={0}
            isExpanded={false}
            onToggleExpand={jest.fn()}
            onEdit={jest.fn()}
            onDuplicate={jest.fn()}
            onDelete={jest.fn()}
            isInitialAnimationPhase={true}
            animatedPersonaIds={animatedPersonaIds}
          />
        );
      });

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(parallelSpy).not.toHaveBeenCalled();

      act(() => {
        tree!.unmount();
      });

      expect(cancelRafSpy).toHaveBeenCalledWith(4242);

      if (rafCallback) {
        (rafCallback as FrameRequestCallback)(16);
      }
      expect(parallelSpy).not.toHaveBeenCalled();
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      interactionSpy.mockRestore();
      parallelSpy.mockRestore();
    }
  });

  it('PersonaCard stops in-flight Animated.parallel during effect cleanup and unmount', () => {
    jest.useFakeTimers();
    const origParallel = Animated.parallel;
    const tracked: Array<{ started: boolean; stopped: boolean; finishResult: { finished: boolean } | null }> = [];
    const parallelSpy = jest.spyOn(Animated, 'parallel').mockImplementation((anims: any) => {
      const real = origParallel(anims);
      const record: { started: boolean; stopped: boolean; finishResult: { finished: boolean } | null } = {
        started: false,
        stopped: false,
        finishResult: null,
      };
      tracked.push(record);
      return {
        start: (cb?: any) => {
          record.started = true;
          return real.start((res: { finished: boolean }) => {
            record.finishResult = res;
            cb?.(res);
          });
        },
        stop: () => {
          record.stopped = true;
          return real.stop();
        },
        reset: () => real.reset(),
      } as any;
    });
    const rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(16);
      return 5151;
    });
    const interactionSpy = jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb: any) => {
      if (typeof cb === 'function') cb();
      return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() } as any;
    });

    const persona: Persona = {
      id: 'persona-inflight',
      name: 'Test Persona',
      tagline: 'Helpful',
      createdAt: 1700000000000,
    };

    try {
      const animatedPersonaIds = { current: new Set<string>() };
      const onToggle = jest.fn();
      const onEdit = jest.fn();
      const onDup = jest.fn();
      const onDel = jest.fn();
      let tree: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(
          <PersonaCard
            persona={persona}
            index={0}
            isExpanded={false}
            onToggleExpand={onToggle}
            onEdit={onEdit}
            onDuplicate={onDup}
            onDelete={onDel}
            isInitialAnimationPhase={true}
            animatedPersonaIds={animatedPersonaIds}
          />
        );
      });

      expect(tracked.length).toBe(1);
      expect(tracked[0].started).toBe(true);
      expect(tracked[0].stopped).toBe(false);
      expect(tracked[0].finishResult).toBeNull();

      act(() => {
        tree!.update(
          <PersonaCard
            persona={persona}
            index={1}
            isExpanded={false}
            onToggleExpand={onToggle}
            onEdit={onEdit}
            onDuplicate={onDup}
            onDelete={onDel}
            isInitialAnimationPhase={true}
            animatedPersonaIds={animatedPersonaIds}
          />
        );
      });

      expect(tracked[0].stopped).toBe(true);
      expect(tracked[0].finishResult).toEqual({ finished: false });

      act(() => {
        tree!.unmount();
      });
    } finally {
      parallelSpy.mockRestore();
      rafSpy.mockRestore();
      interactionSpy.mockRestore();
      jest.useRealTimers();
    }
  });
});
