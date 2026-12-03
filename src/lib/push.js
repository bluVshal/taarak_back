import { query } from '../db.js'

// Expo's push service forwards messages to Apple and Google, so the API only
// needs each device's Expo push token. Up to 100 messages per request.
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'
const BATCH = 100

export const isExpoToken = (token) => typeof token === 'string' && /^Expo(nent)?PushToken\[[^\]]+\]$/.test(token)

/**
 * Records a message in each member's inbox and pushes it to their devices.
 * `ref` makes it idempotent: a member never gets two messages with the same
 * kind and ref. Returns how many members were newly notified.
 * Push failures are logged, never thrown: the inbox already has the message.
 */
export async function notify(memberIds, { kind, ref = null, title, body, data = {} }) {
  if (memberIds.length === 0) return 0
  const { rows } = await query(
    `INSERT INTO notifications (member_id, kind, ref, title, body)
     SELECT unnest($1::int[]), $2, $3, $4, $5
     ON CONFLICT (member_id, kind, ref) DO NOTHING
     RETURNING member_id`,
    [memberIds, kind, ref, title, body],
  )
  const fresh = rows.map((r) => r.member_id)
  if (fresh.length === 0) return 0

  const { rows: tokens } = await query('SELECT token FROM push_tokens WHERE member_id = ANY($1)', [fresh])
  const messages = tokens.map(({ token }) => ({
    to: token, title, body, sound: 'default', channelId: 'default', data: { kind, ...data },
  }))
  for (let i = 0; i < messages.length; i += BATCH) await send(messages.slice(i, i + BATCH))
  return fresh.length
}

async function send(messages) {
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) return console.error('Expo push failed', response.status, result)
    // Forget devices that have uninstalled the app, so they aren't tried again.
    const gone = (result?.data ?? [])
      .map((ticket, i) => (ticket.details?.error === 'DeviceNotRegistered' ? messages[i].to : null))
      .filter(Boolean)
    if (gone.length) await query('DELETE FROM push_tokens WHERE token = ANY($1)', [gone])
  } catch (error) {
    console.error('Expo push failed', error)
  }
}
