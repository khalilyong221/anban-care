// Only the local Node server issues room links. Ordinary static pages stay local.
;(() => {
  const room = /^#room=([A-Za-z0-9_-]{24})$/.exec(location.hash)
  if (!room || location.protocol !== 'http:') return

  let active
  function connect({ onState, onStatus }) {
    active?.stop()
    let version = -1
    let status
    let stopped = false
    let timer
    let pending = Promise.resolve()
    const update = next => {
      if (!stopped && status !== next) {
        status = next
        onStatus(next)
      }
    }
    async function request(action) {
      let data
      try {
        const url = '/api/room' + (action ? '' : '?since=' + version)
        const response = await fetch(url, {
          method: action ? 'POST' : 'GET',
          headers: { 'Authorization': 'Bearer ' + room[1], 'Content-Type': 'application/json' },
          credentials: 'omit', redirect: 'error', cache: 'no-store', mode: 'same-origin',
          body: action ? JSON.stringify(action) : undefined,
          signal: AbortSignal.timeout(4500)
        })
        if (!response.ok) throw Error('Room unavailable')
        if (response.status !== 204) {
          data = await response.json()
          if (!Number.isInteger(data?.version) || !data.state) throw Error('Invalid room state')
        }
      } catch {
        update('offline')
        return false
      }
      if (stopped) return false
      // A slower poll may arrive after a newer action response.
      if (data && data.version > version) {
        version = data.version
        onState(data.state)
      }
      update('online')
      return true
    }
    async function poll() {
      await request()
      if (!stopped) timer = setTimeout(poll, status === 'online' ? 650 : 2200)
    }
    function send(action) {
      if (status !== 'online' || !action?.type) return Promise.resolve(false)
      pending = pending.then(() => !stopped && status === 'online' && request(action))
      return pending
    }
    function stop() {
      stopped = true
      clearTimeout(timer)
      if (active?.stop === stop) active = undefined
    }
    active = { send, stop }
    update('connecting')
    poll()
    return stop
  }
  window.AnbanLan = { connect, send: action => active?.send(action) ?? Promise.resolve(false) }
})()
