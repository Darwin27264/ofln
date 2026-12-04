import React from 'react';
import { BackHandler, Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { BottomSheet } from '../src/components/BottomSheet';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ top: 0, bottom: 0, left: 0, right: 0 })),
}));

jest.mock('../src/context/ThemeContext', () => ({
  useTheme: jest.fn(() => ({
    theme: {
      mode: 'dark',
      colors: {
        background: '#0D0D0E',
        surface: '#1A1A1E',
        card: '#18181A',
        overlay: 'rgba(0, 0, 0, 0.4)',
        text: '#FFFFFF',
        textSecondary: '#A0A0A5',
        textTertiary: '#707075',
        border: '#2A2A2E',
        borderLight: '#222226',
        primary: '#FFFFFF',
        primaryText: '#000000',
        secondary: '#2E2E34',
        error: '#FF453A',
      },
    },
  })),
}));

jest.mock('../src/components/FrostedGlass', () => ({
  FrostedGlass: ({ children }: any) => children ?? null,
}));

jest.mock('../src/hooks/useFadeScalePresence', () => ({
  useFadeScalePresence: jest.fn((visible: boolean) => visible),
}));

describe('BottomSheet Android BackHandler', () => {
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    (Platform as any).OS = 'android';
  });

  afterEach(() => {
    (Platform as any).OS = originalPlatformOS;
    jest.restoreAllMocks();
  });

  it('does not register BackHandler when visible=false', () => {
    const addSpy = jest.spyOn(BackHandler, 'addEventListener');
    const onClose = jest.fn();

    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <BottomSheet visible={false} onClose={onClose}>
          <Text>Sheet</Text>
        </BottomSheet>,
      );
    });

    expect(addSpy).not.toHaveBeenCalled();

    act(() => {
      tree!.unmount();
    });
  });

  it('registers BackHandler when visible=true, calls onClose and returns true on hardware back, and cleans up when hidden', () => {
    let capturedHandler: (() => boolean | null | undefined) | null = null;
    const removeMock = jest.fn();
    const addSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((event: string, handler: any) => {
        if (event === 'hardwareBackPress') {
          capturedHandler = handler;
        }
        return { remove: removeMock } as any;
      });

    const onClose = jest.fn();
    let tree: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(
        <BottomSheet visible={true} onClose={onClose}>
          <Text>Sheet</Text>
        </BottomSheet>,
      );
    });

    expect(addSpy).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(capturedHandler).not.toBeNull();

    const handled = capturedHandler!();
    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      tree!.update(
        <BottomSheet visible={false} onClose={onClose}>
          <Text>Sheet</Text>
        </BottomSheet>,
      );
    });

    expect(removeMock).toHaveBeenCalledTimes(1);

    act(() => {
      tree!.unmount();
    });
  });

  it('cleans up BackHandler on unmount and invokes updated onClose callback', () => {
    let capturedHandler: (() => boolean | null | undefined) | null = null;
    const removeMock = jest.fn();
    jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((event: string, handler: any) => {
        if (event === 'hardwareBackPress') {
          capturedHandler = handler;
        }
        return { remove: removeMock } as any;
      });

    const firstOnClose = jest.fn();
    const secondOnClose = jest.fn();
    let tree: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(
        <BottomSheet visible={true} onClose={firstOnClose}>
          <Text>Sheet</Text>
        </BottomSheet>,
      );
    });

    act(() => {
      tree!.update(
        <BottomSheet visible={true} onClose={secondOnClose}>
          <Text>Sheet</Text>
        </BottomSheet>,
      );
    });

    const handled = capturedHandler!();
    expect(handled).toBe(true);
    expect(firstOnClose).not.toHaveBeenCalled();
    expect(secondOnClose).toHaveBeenCalledTimes(1);

    act(() => {
      tree!.unmount();
    });

    expect(removeMock).toHaveBeenCalledTimes(1);
  });
});
