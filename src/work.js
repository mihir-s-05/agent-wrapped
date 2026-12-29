import { dateLabel, integer, percent, providerName } from './data.js'

export function duration(ms) {
  if (ms < 1000) return '<1s'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return seconds + 's'
  if (seconds < 3600)
    return Math.floor(seconds / 60) + 'm' + (seconds % 60 ? ' ' + (seconds % 60) + 's' : '')
  const minutes = Math.round(ms / 60000)
  return integer(Math.floor(minutes / 60)) + 'h' + (minutes % 60 ? ' ' + (minutes % 60) + 'm' : '')
}
export function clock(iso) {
  const h = Number(iso.slice(11, 13))
  return (h % 12 || 12) + ':' + iso.slice(14, 16) + (h < 12 ? ' AM' : ' PM')
}
export function busiest(s) {
  const hours = s.prompts ? s.hours : s.total ? s.tokenHours : s.sessionHours
  return {
    label: s.prompts ? 'T3 messages' : s.total ? 'tokens' : 'session starts',
    hour: hours.indexOf(Math.max(...hours)),
    hours,
  }
}

// The order breaks ties. Each title has a specific reason, calculated entirely
// from the selected sessions. No external rankings or random rerolls.
export function personality(s) {
  const peak = s.time?.peak
  const days = s.days.size
  const title = (first, second, style, reason) => ({ first, second, style, reason })
  if (peak?.count >= 8)
    return title(
      'Air Traffic',
      'Controller',
      'flight',
      `At ${clock(peak.at)} on ${dateLabel(peak.at.slice(0, 10))}, you had ${integer(peak.count)} agents to keep track of.`,
    )
  if (s.handoffs.total >= 10) {
    const n = s.handoffs.pairs.length
    return title(
      'Relay',
      'Captain',
      'flight',
      n === 1
        ? `One pair of models accounted for all ${integer(s.handoffs.total)} handoffs.`
        : `${integer(n)} pairs of models passed ${integer(s.handoffs.total)} tasks between them.`,
    )
  }
  if (s.streak >= 30)
    return title(
      'Marathon',
      'Runner',
      'crown',
      `You used agents for ${integer(s.streak)} days straight, from ${dateLabel(s.start)} to ${dateLabel(s.end)}.`,
    )
  const { hours, label } = busiest(s)
  const total = hours.reduce((n, x) => n + x, 0)
  const share = (start, end) => hours.slice(start, end).reduce((n, x) => n + x, 0)
  if (days >= 4 && total) {
    const night = share(0, 5),
      morning = share(5, 9)
    if (night >= total * 0.35)
      return title(
        'Night',
        'Owl',
        'moon',
        `${percent(night, total)} of your ${label} fell between midnight and 5 AM.`,
      )
    if (morning >= total * 0.4)
      return title(
        'Early',
        'Bird',
        'sun',
        `${percent(morning, total)} of your ${label} fell between 5 and 9 AM.`,
      )
  }
  if (s.agents.length >= 3)
    return title(
      'Agent',
      'Scout',
      'crown',
      `You tried ${integer(s.agents.length)} coding agents this year. ${providerName(s.agents[0].name)} ${s.total ? 'handled the most tokens.' : 'had the most sessions.'}`,
    )
  if (peak?.count >= 2)
    return title(
      'Double',
      'Shift',
      'flight',
      `On ${dateLabel(peak.at.slice(0, 10))} you had ${integer(peak.count)} agents running side by side.`,
    )
  if (days >= 7)
    return title('The', 'Regular', 'sun', `You came back on ${integer(days)} different days this year.`)
  if (s.sessions === 1)
    return title(
      'Solo',
      'Artist',
      'crown',
      `You ran one session with ${providerName(s.agents[0].name)} on ${dateLabel(s.peak.name)}.`,
    )
  return title(
    'Short',
    'Sprint',
    'sun',
    `You ran ${integer(s.sessions)} sessions in ${days === 1 ? 'a single day' : integer(days) + ' active days'}.`,
  )
}
