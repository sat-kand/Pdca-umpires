import { test } from '@playwright/test';

// Given / When / Then steps for tests written as scenarios. Each is a named step in the report, so the report reads as the scenario:
//   Given the umpire is Available ...   When the officer publishes ...   Then the umpire sees ...   And ...
const step = (word: string) => <T>(text: string, body: () => Promise<T> | T): Promise<T> => test.step(`${word} ${text}`, body);

export const Given = step('Given');
export const When = step('When');
export const Then = step('Then');
export const And = step('And');
export const But = step('But');
