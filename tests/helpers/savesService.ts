// A pretend cloud saves service: the few rules the game leans on, as Longlight's
// Worker keeps them (Jxstrr0/Kelbo.Website, .github/worker/saves.js). `over` in
// a PUT is the receivedAt of the copy it means to replace, or 0 for none.

export function savesService() {
  let row: { savedAt: number; receivedAt: number; code: string } | null = null
  const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status })
  return {
    async ask(method: string, body?: string): Promise<Response> {
      if (method !== 'PUT') return row ? reply(row) : reply({ error: 'no save for this code' }, 404)
      const { savedAt, code, over } = JSON.parse(body!) as { savedAt: number; code: string; over?: number }
      const there = row?.receivedAt ?? 0
      if (row?.code === code) return reply({ ok: true, savedAt, receivedAt: there, unchanged: true })
      if (over !== undefined && over !== there) return reply({ error: 'another copy is there', receivedAt: there }, 409)
      row = { savedAt, receivedAt: Math.max(Date.now(), there + 1), code }
      return reply({ ok: true, savedAt, receivedAt: row.receivedAt })
    },
  }
}
