/**
 * Adds demo photos to the Harmony Recording Studio tenant (run seed:studio first).
 *
 *   npm run seed:studio-images   (idempotent — only fills rows that have no photo yet)
 *
 * Uploads to the same S3 bucket and key layout the app's own upload actions use
 * (tenants/<tenantId>/resource-types | resources | resource-setups/<setupId>), so
 * deleting a row in the UI later cleans up its object. Every use gets its OWN
 * copy of the file: the delete guard removes the object a row points at, so two
 * rows sharing one object would break each other's photo.
 *
 * Photo credits: scripts/demo-assets/studio/CREDITS.md
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { loadEnv } from './env'

const SLUG = 'harmony-studio'

async function main() {
  loadEnv()
  const { DATABASE_URL_OWNER, S3_BUCKET, S3_PUBLIC_URL_BASE, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env
  if (!DATABASE_URL_OWNER || !S3_BUCKET || !S3_PUBLIC_URL_BASE || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error('DATABASE_URL_OWNER and the S3_* variables must be set in .env.local')
  }
  const endpoint = process.env.S3_ENDPOINT || undefined
  const s3 = new S3Client({
    region: process.env.S3_REGION || 'auto',
    endpoint,
    forcePathStyle: !!endpoint,
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  })
  const base = S3_PUBLIC_URL_BASE.replace(/\/$/, '')

  async function upload(file: string, prefix: string): Promise<string> {
    const body = readFileSync(resolve(process.cwd(), 'scripts/demo-assets/studio', `${file}.jpg`))
    const key = `${prefix}/${randomUUID()}.jpg`
    await s3.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: body, ContentType: 'image/jpeg' }))
    return `${base}/${key}`
  }

  const db = new Client({ connectionString: DATABASE_URL_OWNER })
  await db.connect()
  try {
    const t = await db.query<{ id: string }>('select id from public.tenants where slug = $1', [SLUG])
    if (!t.rowCount) throw new Error(`Tenant ${SLUG} not found — run npm run seed:studio first`)
    const tenantId = t.rows[0].id
    let added = 0

    const types: Record<string, string> = {
      'Recording Studio': 'control1',
      'Podcast Room': 'pod3',
      'Mixing & Mastering Suite': 'mix1',
    }
    for (const [name, file] of Object.entries(types)) {
      const r = await db.query(`select id from public.resource_types where tenant_id=$1 and name=$2 and image_url is null`, [tenantId, name])
      if (!r.rowCount) continue
      const url = await upload(file, `tenants/${tenantId}/resource-types`)
      await db.query('update public.resource_types set image_url=$1 where id=$2', [url, r.rows[0].id])
      added++
    }

    const resources: Record<string, string> = {
      'Studio A': 'live3',
      'Studio B': 'mic1',
      'Podcast Room 1': 'pod1',
      'Podcast Room 2': 'pod3',
      'Mixing Suite': 'mix2',
    }
    for (const [name, file] of Object.entries(resources)) {
      const r = await db.query(`select id from public.resources where tenant_id=$1 and name=$2 and image_url is null`, [tenantId, name])
      if (!r.rowCount) continue
      const url = await upload(file, `tenants/${tenantId}/resources`)
      await db.query('update public.resources set image_url=$1 where id=$2', [url, r.rows[0].id])
      added++
    }

    // Setup photos: position 1 is the card cover on the public booking page (max 3 per setup).
    const setups: Record<string, string[]> = {
      'Studio A|Vocal Recording': ['mic1', 'control1'],
      'Studio A|Band Session': ['live3', 'control1'],
      'Studio A|Full-Day Package': ['live3', 'mix2', 'control1'],
      'Studio B|Voice-over': ['mic1'],
      'Studio B|Advertisement': ['control1', 'mic1'],
      'Podcast Room 1|Audio Podcast': ['pod1'],
      'Podcast Room 1|Video Podcast': ['pod1', 'pod3'],
    }
    for (const [key, files] of Object.entries(setups)) {
      const [resName, setupName] = key.split('|')
      const s = await db.query<{ id: string }>(
        `select s.id from public.resource_setups s join public.resources r on r.id = s.resource_id
          where s.tenant_id=$1 and r.name=$2 and s.name=$3
            and not exists (select 1 from public.resource_setup_images i where i.setup_id = s.id)`,
        [tenantId, resName, setupName],
      )
      if (!s.rowCount) continue
      for (let i = 0; i < files.length; i++) {
        const url = await upload(files[i], `tenants/${tenantId}/resource-setups/${s.rows[0].id}`)
        await db.query(
          `insert into public.resource_setup_images (tenant_id, setup_id, url, position) values ($1,$2,$3,$4)`,
          [tenantId, s.rows[0].id, url, i + 1],
        )
        added++
      }
    }
    console.log(added ? `✓ ${added} images uploaded and linked` : '• every row already has its photos — nothing to do')
  } finally {
    await db.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
