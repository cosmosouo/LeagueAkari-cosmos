import 'reflect-metadata'

import type { FindOperator } from 'typeorm'
import { describe, expect, it } from 'vitest'

import { Setting } from '../../storage/entities/Settings'
import type { MigrationContext } from './context'
import {
  CHAMPION_DATA_SOURCE_PREFERENCES_KEY,
  MIGRATION_FROM_152,
  migrateFrom152
} from './from-1-5-2'

function setup(initial: Record<string, unknown> = {}) {
  const settings = new Map(
    Object.entries(initial).map(([key, value]) => [key, Setting.create(key, value)])
  )
  const context = {
    manager: {
      findOneBy: async (_: unknown, { key }: { key: string | FindOperator<string> }) =>
        settings.get(typeof key === 'string' ? key : key.value),
      save: async (setting: Setting) => settings.set(setting.key, setting)
    },
    logger: { info: () => {} }
  }

  return { settings, context: context as unknown as MigrationContext }
}

describe('from 1.5.2 migration', () => {
  it('updates the old OP.GG source default once while keeping source enablement', async () => {
    const { context, settings } = setup({
      [CHAMPION_DATA_SOURCE_PREFERENCES_KEY]: {
        enabled: { opgg: true, qq101: false },
        defaultSource: 'opgg'
      }
    })

    await migrateFrom152(context)

    expect(settings.get(CHAMPION_DATA_SOURCE_PREFERENCES_KEY)?.value).toEqual({
      enabled: { opgg: true, qq101: false },
      defaultSource: 'qq101'
    })
    expect(settings.get(MIGRATION_FROM_152)?.value).toBe(MIGRATION_FROM_152)
  })

  it('keeps a later explicit OP.GG default after the migration has run', async () => {
    const { context, settings } = setup({
      [CHAMPION_DATA_SOURCE_PREFERENCES_KEY]: {
        enabled: { opgg: true, qq101: true },
        defaultSource: 'opgg'
      },
      [MIGRATION_FROM_152]: MIGRATION_FROM_152
    })

    await migrateFrom152(context)

    expect(settings.get(CHAMPION_DATA_SOURCE_PREFERENCES_KEY)?.value).toEqual({
      enabled: { opgg: true, qq101: true },
      defaultSource: 'opgg'
    })
  })
})
