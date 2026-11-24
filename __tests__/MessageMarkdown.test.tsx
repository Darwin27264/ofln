jest.mock('@react-native-clipboard/clipboard', () => ({
  setString: jest.fn(),
}));

jest.mock('react-native-vector-icons/Ionicons', () => 'Ionicons');

jest.mock('react-native-markdown-display', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: ({ rules, style, children }: any) => (
      <View>
        {rules?.textgroup?.({ key: 'tg-1' }, String(children), [], style || {})}
      </View>
    ),
    MarkdownIt: jest.fn(() => ({})),
  };
});

jest.mock('../src/context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: true,
    theme: {
      mode: 'dark',
      colors: {
        border: '#333',
        text: '#fff',
        textSecondary: '#aaa',
        textTertiary: '#666',
        accent: '#f5a623',
      },
    },
  }),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { MessageMarkdown } from '../src/components/MessageMarkdown';

describe('MessageMarkdown text selection', () => {
  it('renders selectable textgroups by default for assistant and OCR replies', () => {
    let tree: any;
    act(() => {
      tree = renderer.create(
        <MessageMarkdown content="Hello **world**" color="#ffffff" />,
      );
    });
    const texts = tree.root.findAllByType('Text');
    expect(texts.some((node: any) => node.props.selectable === true)).toBe(true);
  });

  it('respects selectable={false} when overridden (e.g. user bubbles)', () => {
    let tree: any;
    act(() => {
      tree = renderer.create(
        <MessageMarkdown
          content="User prompt"
          color="#ffffff"
          selectable={false}
        />,
      );
    });
    const texts = tree.root.findAllByType('Text');
    expect(texts.some((node: any) => node.props.selectable === true)).toBe(false);
    expect(texts.some((node: any) => node.props.selectable === false)).toBe(true);
  });
});
