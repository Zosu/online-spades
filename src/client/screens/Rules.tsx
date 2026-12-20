/**
 * @file The page of rules, which can be read without signing in.
 */

import { Logo } from '../art/Logo.tsx'
import { Link } from '../router.tsx'
import { RulesText } from './RulesText.tsx'

/** The rules as a page of their own. */
export function RulesScreen() {
  return (
    <main className="page">
      <Logo />
      <section className="panel"><h1>How to play</h1><RulesText /></section>
      <nav><Link href="/">Home</Link></nav>
    </main>
  )
}
