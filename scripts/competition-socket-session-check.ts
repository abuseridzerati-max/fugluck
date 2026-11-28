// Real HTTP/Socket.IO auth boundary with an in-memory account lookup. No SQL,
// competition entry, wallet action, hosted credential, or database connection.
import { createServer } from 'node:http'
import express from 'express'
import cookieParser from 'cookie-parser'
import { Server } from 'socket.io'
import { io as connect } from 'socket.io-client'
import jwt from 'jsonwebtoken'

let passes=0,failures=0
function check(label:string,condition:unknown){console.log(`${condition?'PASS':'FAIL'} ${label}`);condition?passes++:failures++}
async function main(){
  process.env.APP_ENV='test';process.env.NODE_ENV='test'
  process.env.DATABASE_URL='postgresql://unused@127.0.0.1:1/fugluck_socket_session_test'
  process.env.JWT_SECRET='socket-session-test-only-secret'
  const tokens=await import('../packages/server/src/auth/jwt')
  const {db,pool}=await import('../packages/server/src/db/client')
  const {socketAuthMiddleware}=await import('../packages/server/src/matchmaking/socketAuth')
  const {authRouter}=await import('../packages/server/src/routes/auth')
  let accountStatus='active'
  const originalFind=db.query.users.findFirst
  const originalQuery=pool.query
  pool.query=(async()=>({rows:[],rowCount:0})) as typeof originalQuery
  db.query.users.findFirst=(async()=>({id:'socket_fixture',username:'Socket Fixture',passwordHash:'socket-fixture-only',status:accountStatus,isEmailVerified:true})) as typeof originalFind
  const app=express();app.use(cookieParser());app.use(express.json());app.use('/api/auth',authRouter)
  const http=createServer(app),io=new Server(http)
  io.use(socketAuthMiddleware)
  io.on('connection',socket=>socket.emit('fixture:identity',{userId:socket.data.userId,isGuest:socket.data.isGuest}))
  await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve))
  const address=http.address() as {port:number};const url=`http://127.0.0.1:${address.port}`
  async function identity(auth:Record<string,unknown>,transport:'polling'|'websocket',cookie?:string){
    const s=connect(url,{auth,transports:[transport],reconnection:false,autoConnect:false,extraHeaders:cookie?{Cookie:cookie}:undefined})
    return new Promise<any>((resolve,reject)=>{
      const timeout=setTimeout(()=>{s.disconnect();reject(Error('Socket fixture timed out'))},4000)
      const done=(result:unknown)=>{clearTimeout(timeout);s.disconnect();resolve(result)}
      s.on('fixture:identity',done);s.on('connect_error',error=>done({error:error.message}));s.connect()
    })
  }
  try{
    const cookie=`${tokens.SESSION_COOKIE_NAME}=${tokens.signSessionToken({sub:'socket_fixture'},'socket-fixture-only')}`
    const anonymous=await fetch(`${url}/api/auth/socket-ticket`,{method:'POST'})
    check('anonymous HTTP cannot obtain socket proof',anonymous.status===401)
    const response=await fetch(`${url}/api/auth/socket-ticket`,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({userId:'attacker'})})
    const {token}=await response.json() as {token:string}
    check('signed-in HTTP obtains a non-cacheable socket proof',response.status===200&&response.headers.get('cache-control')==='no-store')
    check('ticket identity comes only from the verified cookie',tokens.verifySocketTicket(token)?.sub==='socket_fixture')
    const decoded=jwt.decode(token) as jwt.JwtPayload
    check('ticket lifetime is limited to sixty seconds',(decoded.exp??0)-(decoded.iat??0)===60)
    check('socket proof cannot authenticate HTTP sessions',tokens.verifySessionToken(token)===null)
    check('ordinary session JWT cannot be used as a socket ticket',tokens.verifySocketTicket(tokens.signSessionToken({sub:'socket_fixture'}))===null)
    check('malformed and missing tickets are rejected',[null,undefined,123,'invalid',''].every(value=>tokens.verifySocketTicket(value)===null))
    const forged=jwt.sign({sub:'socket_fixture',purpose:'socket'},'different-secret',{issuer:'fugluck:test',audience:'fugluck:test:socket',expiresIn:60})
    check('forged socket ticket is rejected',tokens.verifySocketTicket(forged)===null)
    const expired=jwt.sign({sub:'socket_fixture',purpose:'socket'},process.env.JWT_SECRET,{issuer:'fugluck:test',audience:'fugluck:test:socket',expiresIn:-1})
    check('expired socket ticket is rejected',tokens.verifySocketTicket(expired)===null)
    process.env.APP_ENV='staging'
    check('socket tickets cannot cross deployment environments',tokens.verifySocketTicket(token)===null)
    process.env.APP_ENV='test'
    for(const transport of ['polling','websocket'] as const){
      const result=await identity({socketTicket:token},transport)
      check(`${transport} authenticates HTTP account without a socket cookie`,result.userId==='socket_fixture'&&result.isGuest===false)
      const invalid=await identity({socketTicket:'invalid'},transport,cookie)
      check(`${transport} rejects invalid explicit proof without downgrading to guest`,invalid.error==='unauthorized')
    }
    const existing=await identity({},'polling',cookie)
    check('existing cookie-only socket authentication is preserved',existing.userId==='socket_fixture'&&existing.isGuest===false)
    const guest=await identity({},'websocket')
    check('ordinary unauthenticated guest play is preserved',guest.userId.startsWith('guest_')&&guest.isGuest===true)
    accountStatus='banned'
    const bannedHttp=await fetch(`${url}/api/auth/socket-ticket`,{method:'POST',headers:{Cookie:cookie}})
    check('banned account cannot obtain a socket ticket',bannedHttp.status===403)
    const bannedSocket=await identity({socketTicket:token},'websocket')
    check('account status is rechecked when the ticket is used',bannedSocket.error==='account_suspended')

    // -------------------------------------------------------------------------
    // End-to-End Tournament Join -> Start -> Playable Match Handoff Regression
    // -------------------------------------------------------------------------
    accountStatus='active'
    const { AuthorityRuntime } = await import('../packages/server/src/competitions/authorityRuntime')
    const { GEL_KNOCKOUT_CONFIG_GAMES } = await import('../packages/server/src/competitions/tournamentPersistence')
    const { registerPresence, unregisterPresence } = await import('../packages/server/src/matchmaking/presence')
    const { getServerGamePlugin } = await import('../packages/server/src/games/registry')
    const { getCertifiedGameIds } = await import('@fugluck/shared')

    check(
      'GEL knockout config catalog stays scoped to migration 0013 CHECK-constrained games so pumpTournaments never crashes',
      GEL_KNOCKOUT_CONFIG_GAMES.length === 2 &&
        GEL_KNOCKOUT_CONFIG_GAMES.includes('space-blaster') &&
        GEL_KNOCKOUT_CONFIG_GAMES.includes('cyber-hopper') &&
        getCertifiedGameIds().length >= 10,
    )

    // In-memory AuthorityStore simulating a 2-player tournament bracket handoff
    const epochs = new Map<string, number>()
    const readySessions = new Set<string>()
    let startedRun = false
    let bracketState: 'READY' | 'ACTIVE' = 'READY'
    const instanceId = 'inst_e2e_handoff_1'
    const bracketMatchId = 'bracket_e2e_handoff_1'
    pool.query = (async (sqlText: unknown) => {
      const q = String(sqlText)
      if (q.includes("FROM competition_tournaments WHERE state='PLAYING'")) {
        return { rows: [{ instance_id: instanceId }], rowCount: 1 }
      }
      if (q.includes('FROM competition_bracket_matches') && bracketState === 'READY') {
        return { rows: [{ id: bracketMatchId, instance_id: instanceId }], rowCount: 1 }
      }
      return { rows: [], rowCount: 0 }
    }) as typeof originalQuery

    const inMemoryStore = {
      accounting: undefined,
      async create(instId: string, _capTicks: number, seed = 127, bMatchId?: string) {
        bracketState = 'ACTIVE'
        const plugin = getServerGamePlugin('space-blaster')!
        return {
          id: `run_${instId}`,
          instanceId: instId,
          matchId: `match_${instId}`,
          gameId: 'space-blaster',
          version: plugin.authorityVersion,
          seed,
          bracketMatchId: bMatchId,
          readyMs: 30_000,
          sessions: [
            { sessionId: `sess_p1_${instId}`, userId: 'tourney_p1' },
            { sessionId: `sess_p2_${instId}`, userId: 'tourney_p2' },
          ],
        }
      },
      async bind(_id: string, sessionId: string) {
        const next = (epochs.get(sessionId) ?? 0) + 1
        epochs.set(sessionId, next)
        return next
      },
      async renew(ids: string[]) {
        return new Set(ids)
      },
      async ready(_id: string, sessionId: string) {
        readySessions.add(sessionId)
      },
      async start() {
        startedRun = true
        const startAt = Date.now() + 120
        return { startAt, deadline: startAt + 60_000 }
      },
      async result() {},
      async decide(id: string, reason: string) {
        return { instanceId: id, status: 'VOIDED', reason, winnerUserId: null }
      },
      async recover() {},
      async resumeOutcome() {
        return null
      },
      async close() {},
    }

    const runtime = new AuthorityRuntime(inMemoryStore as any, { countdownMs: 120, capTicks: 1200 })
    const handoffHttp = createServer()
    const handoffIo = new Server(handoffHttp)
    const handoffClients: ReturnType<typeof connect>[] = []

    handoffIo.on('connection', (socket) => {
      const userId = String(socket.handshake.auth.userId)
      const kind = String(socket.handshake.auth.kind ?? 'competition')
      socket.data.userId = userId
      socket.data.username = userId
      socket.data.isGuest = false
      registerPresence(socket as any)
      runtime.register(socket as any)
      if (kind === 'competition') {
        runtime.registerCompetitionSocket(userId, instanceId, socket as any)
      }
      socket.on('disconnect', () => unregisterPresence(socket as any))
    })

    await new Promise<void>((resolve) => handoffHttp.listen(0, '127.0.0.1', resolve))
    const handoffPort = (handoffHttp.address() as { port: number }).port
    const handoffUrl = `http://127.0.0.1:${handoffPort}`

    try {
      const openClient = (userId: string, kind: 'competition' | 'invite') => {
        const client = connect(handoffUrl, {
          transports: ['websocket'],
          auth: { userId, kind },
          reconnection: false,
        })
        handoffClients.push(client)
        return new Promise<ReturnType<typeof connect>>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error(`Timeout connecting ${userId}/${kind}`)), 4000)
          client.once('connect', () => { clearTimeout(t); resolve(client) })
          client.once('connect_error', (err) => { clearTimeout(t); reject(err) })
        })
      }

      const p1Comp = await openClient('tourney_p1', 'competition')
      // Simulate InviteProvider connecting AFTER AuthorityCompetition and overwriting presence.ts!
      const p1Invite = await openClient('tourney_p1', 'invite')
      const p2Comp = await openClient('tourney_p2', 'competition')

      let inviteLeakedSessions = 0
      p1Invite.on('authority:session', () => { inviteLeakedSessions++ })

      const sessions = new Map<string, any>()
      const activeFrames = new Map<string, any>()
      const wirePlayer = (userId: string, sock: ReturnType<typeof connect>) => {
        let seq = 0
        sock.on('authority:probe', (ack: () => void) => ack())
        sock.on('authority:session', (binding: any) => {
          sessions.set(userId, binding)
          sock.emit('authority:ready', binding)
        })
        sock.on('authority:snapshot', (snap: any) => {
          const b = sessions.get(userId)
          if (!b || snap.sessionId !== b.sessionId || snap.epoch !== b.epoch) return
          if (snap.state === 'ACTIVE' && snap.startAt !== null && snap.serverTime >= snap.startAt && snap.tickCount > 0) {
            activeFrames.set(userId, snap)
            if (seq === 0) {
              sock.emit('authority:controls', {
                ...b,
                seq: ++seq,
                snapshot: snap.seq,
                left: false,
                right: true,
                up: false,
                down: false,
                fire: true,
              })
            }
          }
        })
      }

      wirePlayer('tourney_p1', p1Comp)
      wirePlayer('tourney_p2', p2Comp)

      // Launch tournament bracket match via startReadyBracketMatches (exact path invoked on 2nd player join)
      await runtime.startReadyBracketMatches(instanceId)

      const waitUntil = async (fn: () => boolean, timeoutMs = 12_000) => {
        const deadline = Date.now() + timeoutMs
        while (!fn()) {
          if (Date.now() > deadline) return false
          await new Promise((r) => setTimeout(r, 25))
        }
        return true
      }

      const reachedPlay = await waitUntil(
        () => activeFrames.has('tourney_p1') && activeFrames.has('tourney_p2'),
        12_000,
      )

      check('Presence-only InviteProvider socket never steals authority:session', inviteLeakedSessions === 0)
      check(
        'Both joined tournament players receive valid authority:session bindings',
        Boolean(sessions.get('tourney_p1')?.matchId) &&
          sessions.get('tourney_p1')?.matchId === sessions.get('tourney_p2')?.matchId &&
          sessions.get('tourney_p1')?.gameId === 'space-blaster',
      )
      check(
        'Tournament transitions past STARTING into ACTIVE playable state for both players',
        startedRun &&
          readySessions.size === 2 &&
          reachedPlay &&
          (activeFrames.get('tourney_p1')?.tickCount ?? 0) > 0 &&
          (activeFrames.get('tourney_p2')?.tickCount ?? 0) > 0,
      )

      // Simulate brief reconnect mid-match via authority:resume
      const prevEpoch = sessions.get('tourney_p1')?.epoch ?? 0
      p1Comp.disconnect()
      const p1Resumed = await openClient('tourney_p1', 'competition')
      let resumedSession: any = null
      let resumedActiveSnap: any = null
      p1Resumed.on('authority:probe', (ack: () => void) => ack())
      p1Resumed.on('authority:session', (binding: any) => {
        resumedSession = binding
      })
      p1Resumed.on('authority:snapshot', (snap: any) => {
        if (resumedSession && snap.sessionId === resumedSession.sessionId && snap.epoch === resumedSession.epoch && snap.state === 'ACTIVE') {
          resumedActiveSnap = snap
        }
      })
      p1Resumed.emit('authority:resume', { instanceId })
      const resumedOk = await waitUntil(() => Boolean(resumedSession && resumedActiveSnap), 4_000)
      check(
        'Reconnecting player resumes active tournament match with incremented epoch and live snapshots',
        resumedOk && resumedSession?.epoch === prevEpoch + 1 && resumedActiveSnap?.state === 'ACTIVE',
      )
    } finally {
      runtime.close()
      handoffClients.forEach((c) => c.disconnect())
      await new Promise<void>((resolve) => handoffIo.close(() => resolve()))
    }
  }finally{
    db.query.users.findFirst=originalFind
    pool.query=originalQuery
    await new Promise<void>(resolve=>io.close(()=>resolve()));await pool.end()
  }
  console.log(`Competition socket session: ${passes} PASS, ${failures} FAIL`)
  if(failures)process.exitCode=1
}
void main().catch(error=>{console.error(error.message);process.exitCode=1})
