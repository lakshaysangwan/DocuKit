import type { Page } from '@playwright/test';
import { openNote } from '../helpers/view-once';

/**
 * The text-entry tools: tools that start from typed text, not a file.
 *
 * They are exempt by name from the file workspace contract (migrated.ts) by
 * Lakshay's decision of 2026-12-04, and are held to text-contract.spec.ts
 * instead. Each one must be built on TextToolFrame
 * (src/components/islands/workspace/TextToolFrame.tsx).
 *
 * The coordinator edits this list, as with migrated.ts.
 */
export interface TextTool {
  slug: string;
  name: string;
  /** The page path, with a trailing slash. */
  path: string;
  /** data-testid of the text box. */
  inputTestId: string;
  /** Open the tool and type some text; the action must then be available. */
  enter: (page: Page) => Promise<void>;
}

export const TEXT_TOOLS: TextTool[] = [
  {
    slug: 'one-time-note',
    name: 'One-Time Note',
    path: '/one-time-note/',
    inputTestId: 'note-input',
    enter: async (page) => {
      await openNote(page, 'Door code: 4821');
    },
  },
];
