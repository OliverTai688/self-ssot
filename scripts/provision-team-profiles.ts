import "./load-local-env"
import type { UserRole } from "@prisma/client"

import { db as prisma } from "../src/lib/db"

const ALLOWED_ROLES: UserRole[] = ["OWNER", "PARTNER", "CLIENT"]

type TeamProfileEntry = {
  email: string
  role: UserRole
  fullName: string | null
}

function parseTeamProfiles(raw: string): TeamProfileEntry[] {
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [email, role, ...nameParts] = entry.split(":").map((part) => part.trim())

      if (!email || !email.includes("@")) {
        throw new Error(`Invalid email in PERSONAL_OS_TEAM_PROFILES entry: "${entry}"`)
      }

      const upperRole = (role ?? "").toUpperCase() as UserRole
      if (!ALLOWED_ROLES.includes(upperRole)) {
        throw new Error(
          `Invalid role "${role}" for ${email}. Must be one of: ${ALLOWED_ROLES.join(", ")}`,
        )
      }

      const fullName = nameParts.join(":").trim() || null

      return { email: email.toLowerCase(), role: upperRole, fullName }
    })
}

async function main() {
  const raw = process.env.PERSONAL_OS_TEAM_PROFILES

  if (!raw) {
    console.error(
      "PERSONAL_OS_TEAM_PROFILES is not set. Set it in .env.local as a comma-separated list of email:ROLE:Full Name entries.",
    )
    console.error(
      'Example: PERSONAL_OS_TEAM_PROFILES="owner@example.com:OWNER:Owner Name,partner@example.com:PARTNER:Partner Name"',
    )
    process.exit(1)
  }

  const entries = parseTeamProfiles(raw)

  if (entries.length === 0) {
    console.error("PERSONAL_OS_TEAM_PROFILES parsed to zero entries.")
    process.exit(1)
  }

  console.log(`Provisioning ${entries.length} team profile(s)...`)

  for (const entry of entries) {
    const profile = await prisma.profile.upsert({
      where: { email: entry.email },
      update: {
        role: entry.role,
        ...(entry.fullName ? { fullName: entry.fullName } : {}),
      },
      create: {
        email: entry.email,
        fullName: entry.fullName,
        role: entry.role,
      },
    })

    console.log(`- ${profile.email} -> role=${profile.role} (id=${profile.id})`)
  }

  console.log("Done.")
  console.log(
    "Reminder: Profile rows alone do not grant login. Each email must also exist as a Supabase Auth user " +
      "(Supabase Dashboard -> Authentication -> Users -> Invite user) before magic-link sign-in works, " +
      "since signInWithOtp is called with shouldCreateUser: false.",
  )
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
