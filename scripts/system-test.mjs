// Black-box system test exercising the golden path described in TRD.md
// section 9 ("System" row) against the three real services started by
// docker-compose — no in-process mocking, just HTTP calls.
const TIME_OFF_URL = 'http://localhost:3000'
const HCM_URL = 'http://localhost:3001'
const EXAMPLEHR_URL = 'http://localhost:3002'

let failures = 0

function assert(condition, message) {
  if (!condition) {
    failures += 1
    console.error(`✗ ${message}`)
  } else {
    console.log(`✓ ${message}`)
  }
}

async function json(method, url, body, token) {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => null)
  return { status: response.status, data }
}

async function createUser(name, email, role) {
  const { status, data } = await json('POST', `${EXAMPLEHR_URL}/users`, {
    name,
    email,
    password: 'super-secret',
    role,
  })
  assert(status === 201, `creates ${role} user ${email}`)
  return data.user
}

async function login(email) {
  const { status, data } = await json('POST', `${EXAMPLEHR_URL}/sessions`, {
    email,
    password: 'super-secret',
  })
  assert(status === 201, `logs in as ${email}`)
  return data.accessToken
}

async function seedBalance(employeeId, locationId, balance) {
  const { status } = await json('POST', `${HCM_URL}/admin/seed-balance`, {
    employeeId,
    locationId,
    balance,
  })
  assert(status === 204, `seeds HCM balance for ${employeeId}/${locationId}`)
}

async function applyBonus(employeeId, locationId, days) {
  const { status } = await json('POST', `${HCM_URL}/admin/apply-bonus`, {
    employeeId,
    locationId,
    days,
  })
  assert(status === 204, `applies a ${days}-day bonus for ${employeeId}/${locationId}`)
}

async function waitUntilReady(url, label, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      await fetch(url)
      console.log(`✓ ${label} is up`)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  throw new Error(`${label} did not become ready within ${timeoutMs}ms`)
}

async function main() {
  await waitUntilReady(`${TIME_OFF_URL}/time-off-requests/me`, 'time-off-service')
  await waitUntilReady(`${HCM_URL}/balances?employeeId=x&locationId=x`, 'hcm-mock')
  await waitUntilReady(`${EXAMPLEHR_URL}/users/x`, 'examplehr-mock')

  const suffix = Date.now()
  const locationId = `loc-system-${suffix}`

  const employee = await createUser('Employee', `employee-${suffix}@example.com`, 'EMPLOYEE')
  const manager = await createUser('Manager', `manager-${suffix}@example.com`, 'MANAGER')
  const employeeToken = await login(`employee-${suffix}@example.com`)
  const managerToken = await login(`manager-${suffix}@example.com`)

  // --- Golden path: create -> approve -> debited in the HCM ---
  await seedBalance(employee.id, locationId, 5)

  const created = await json(
    'POST',
    `${TIME_OFF_URL}/time-off-requests`,
    { locationId, startDate: '2026-01-01', endDate: '2026-01-02', daysRequested: 2 },
    employeeToken,
  )
  assert(created.status === 201, 'creates a time-off request')
  assert(
    created.data?.timeOffRequest.status === 'PENDING_APPROVAL',
    'new request starts as PENDING_APPROVAL',
  )
  const requestId = created.data?.timeOffRequest.id

  const approved = await json(
    'POST',
    `${TIME_OFF_URL}/time-off-requests/${requestId}/approve`,
    undefined,
    managerToken,
  )
  assert(approved.status === 201, 'manager approves the request')
  assert(approved.data?.timeOffRequest.status === 'APPROVED', 'request becomes APPROVED')

  const hcmBalance = await json(
    'GET',
    `${HCM_URL}/balances?employeeId=${employee.id}&locationId=${locationId}`,
  )
  assert(hcmBalance.data?.balance === 3, 'HCM balance reflects the real debit (5 - 2 = 3)')

  // --- External balance change mid-flow: a bonus lands between creation
  // and approval, and the pessimistic revalidation at approval time must
  // see it (TRD.md section 5 and the "interesting challenges" in the
  // prompt) ---
  const secondRequest = await json(
    'POST',
    `${TIME_OFF_URL}/time-off-requests`,
    { locationId, startDate: '2026-02-01', endDate: '2026-02-04', daysRequested: 3 },
    employeeToken,
  )
  assert(secondRequest.status === 201, 'creates a second request against the remaining balance (3)')
  const secondRequestId = secondRequest.data?.timeOffRequest.id

  // Balance is 0 right now (3 reserved by the pending request above). A
  // work-anniversary bonus lands directly in the HCM, independently of
  // time-off-service.
  await applyBonus(employee.id, locationId, 4)

  const secondApproval = await json(
    'POST',
    `${TIME_OFF_URL}/time-off-requests/${secondRequestId}/approve`,
    undefined,
    managerToken,
  )
  assert(secondApproval.status === 201, 'manager approves the second request')
  assert(
    secondApproval.data?.timeOffRequest.status === 'APPROVED',
    'second request is APPROVED because the bonus was picked up at revalidation time',
  )

  const finalBalance = await json(
    'GET',
    `${HCM_URL}/balances?employeeId=${employee.id}&locationId=${locationId}`,
  )
  // 3 (after first debit) + 4 (bonus) - 3 (second debit) = 4
  assert(finalBalance.data?.balance === 4, 'final HCM balance accounts for both debits and the bonus')

  // --- Defensive paths exposed over HTTP ---
  const unauthorized = await fetch(`${TIME_OFF_URL}/time-off-requests/pending`)
  assert(unauthorized.status === 401, 'rejects unauthenticated access to the pending list')

  const forbidden = await json('GET', `${TIME_OFF_URL}/time-off-requests/pending`, undefined, employeeToken)
  assert(forbidden.status === 403, 'rejects an EMPLOYEE calling a MANAGER-only route')

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`)
    process.exit(1)
  }

  console.log('\nAll system checks passed.')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
