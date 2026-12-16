import {
  spotImportReplySchema,
  type SpotImportInput,
  type SpotImportReply,
} from '@tripboard/shared'
import { requestJson } from '../api/http'

export function importSpots(
  tripId: string,
  body: SpotImportInput,
): Promise<SpotImportReply> {
  return requestJson(
    `/api/trips/${tripId}/spots/import`,
    spotImportReplySchema,
    { method: 'POST', body: JSON.stringify(body) },
  )
}
