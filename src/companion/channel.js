// Open only a numeric loopback address. The website can supply the calendar,
// never a command, file path, SSH host or list of devices. Pair one document
// in each window, then drop the window-level listeners.
const ready = 'agent-wrapped:ready:1'
const connect = 'agent-wrapped:connect:1'
const lifetime = 20 * 60 * 1000
const timeout = 10000

export function openCompanion({ port, year, zone, onConnected, onScans, onError }) {
  if (window.top !== window) throw Error('Open Agent Wrapped in its own tab to connect.')
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('Choose a port between 1024 and 65535.')
  const origin = 'http://127.0.0.1:' + port
  const key = crypto.randomUUID()
  const popup = window.open(origin + '/connect#' + key, '_blank', 'popup,width=585,height=795')
  if (!popup) throw Error('Allow pop-ups for this site, then try again.')
  let channel,
    done = false,
    receiving = false
  function stop(close = true) {
    if (done) return
    done = true
    clearTimeout(timer)
    clearInterval(check)
    window.removeEventListener('message', hello)
    window.removeEventListener('pagehide', cancel)
    channel?.close()
    if (close && !popup.closed) popup.close()
  }
  function cancel() {
    stop()
  }
  function fail(message) {
    if (done) return
    stop()
    onError(message)
  }
  let timer = setTimeout(
    () => fail('Can’t reach the companion. Start it on this computer, then try again.'),
    timeout,
  )
  const check = setInterval(() => {
    if (popup.closed && !receiving) fail('The companion closed. No results were added.')
  }, 650)
  function hello(event) {
    if (
      event.source !== popup ||
      event.origin !== origin ||
      event.data?.type !== ready ||
      event.data?.key !== key ||
      channel
    )
      return
    window.removeEventListener('message', hello)
    const pair = new MessageChannel()
    channel = pair.port1
    channel.onmessage = async ({ data }) => {
      if (done || receiving) return
      if (data?.type === 'connected') {
        clearTimeout(timer)
        timer = setTimeout(() => fail('Connection expired. Open the companion again.'), lifetime)
        onConnected()
      } else if (data?.type === 'cancel') fail('Connection canceled. No results were added.')
      else if (data?.type === 'scans') {
        receiving = true
        clearTimeout(timer)
        try {
          await onScans(data.scans, data.allYears === true ? null : { year, zone })
          channel.postMessage({ type: 'received' })
          stop(false)
        } catch (err) {
          fail(err.message || 'Couldn’t open the scans.')
        }
      }
    }
    popup.postMessage({ type: connect, key, year, zone }, origin, [pair.port2])
  }
  window.addEventListener('message', hello)
  window.addEventListener('pagehide', cancel)
  return { cancel, focus: () => popup.focus() }
}

export function receiveConnection(origin, onConnect, onFailure) {
  const opener = window.opener
  const key = location.hash.slice(1)
  history.replaceState(null, '', location.pathname)
  if (!opener || window.top !== window || !/^[a-f0-9-]{36}$/.test(key)) {
    onFailure('Open the companion from the Agent Wrapped website to start a scan.')
    return
  }
  let channel
  const timer = setTimeout(() => {
    window.removeEventListener('message', accept)
    onFailure('Couldn’t verify the recap tab. Open the companion from ' + origin + '.')
  }, timeout)
  function accept(event) {
    const data = event.data
    if (
      event.source !== opener ||
      event.origin !== origin ||
      data?.type !== connect ||
      data.key !== key ||
      event.ports.length !== 1 ||
      !Number.isInteger(data.year) ||
      data.year < 2000 ||
      data.year > 2099 ||
      typeof data.zone !== 'string' ||
      data.zone.length > 100
    )
      return
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: data.zone })
    } catch {
      return
    }
    clearTimeout(timer)
    window.removeEventListener('message', accept)
    channel = event.ports[0]
    channel.postMessage({ type: 'connected' })
    onConnect({ channel, origin, year: data.year, zone: data.zone })
  }
  window.addEventListener('message', accept)
  opener.postMessage({ type: ready, key }, origin)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('message', accept)
    channel?.close()
  }
}
