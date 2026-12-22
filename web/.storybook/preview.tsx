import '@fontsource-variable/archivo/wdth.css';
import '../src/styles/app.css';
import type { Preview } from '@storybook/react-vite';
import { setTheme, type Theme } from '../src/lib/theme';

export default {
  globalTypes: {
    theme: {
      description: 'Color theme',
      toolbar: { title: 'Theme', items: ['light', 'dark'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, { globals }) => {
      setTheme(globals.theme as Theme);
      return <Story />;
    },
  ],
  parameters: { a11y: { test: 'error' } },
} satisfies Preview;
