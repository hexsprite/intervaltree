import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Checks the tree's invariants after every mutation. The gap check counts such a
    // failure as a rejection, so its report lists fewer gaps than the laws alone leave.
    env: { INTERVALTREE_DEBUG: '1' },
    include: ['src/**/*.oracle.test.ts'],
  },
})
