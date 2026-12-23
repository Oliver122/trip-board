import net from 'node:net'
import { expandV6 } from '../images/web-fetch.js'

/** R-63-03: the key of a limit by address; an IPv6 address counts as its /64. */
export function ipKey(ip: string): string {
  if (!net.isIPv6(ip)) return ip
  const groups = expandV6(ip)
  if (!groups) return ip
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const [hi, lo] = groups.slice(6) as [number, number]
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.')
  }
  const prefix = groups.slice(0, 4).map((g) => g.toString(16))
  return `${prefix.join(':')}::/64`
}
