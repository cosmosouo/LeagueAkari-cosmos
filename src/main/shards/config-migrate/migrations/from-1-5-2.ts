import { CHAMPION_DATA_SOURCE_ORDER } from '@shared/types/champion-data'
import { Equal } from 'typeorm'

import { Setting } from '../../storage/entities/Settings'
import { type MigrationContext, hasMigration, markMigration } from './context'

export const MIGRATION_FROM_152 = 'akari-migration-from-1.5.2'
export const CHAMPION_DATA_SOURCE_PREFERENCES_KEY = 'champion-data-main/sourcePreferences'

export async function migrateFrom152(context: MigrationContext) {
  if (await hasMigration(context.manager, MIGRATION_FROM_152)) {
    return
  }

  context.logger.info('Start migrating settings', MIGRATION_FROM_152)

  const record = await context.manager.findOneBy(Setting, {
    key: Equal(CHAMPION_DATA_SOURCE_PREFERENCES_KEY)
  })

  if (
    record &&
    typeof record.value === 'object' &&
    record.value !== null &&
    (record.value as { defaultSource?: unknown }).defaultSource === 'opgg'
  ) {
    record.value = {
      ...(record.value as Record<string, unknown>),
      defaultSource: CHAMPION_DATA_SOURCE_ORDER[0]
    }
    await context.manager.save(record)
  }

  await markMigration(context.manager, MIGRATION_FROM_152)

  context.logger.info(`Migration completed, to ${MIGRATION_FROM_152}`)
}
