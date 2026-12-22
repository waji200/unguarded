// What counts as a check, and what is worth protecting. Names only, so add your own with --guard.

/** Calls that find out who is asking, or stop the wrong ones. */
export const GUARD = new RegExp(
  '^(' + [
    'auth', 'getAuth', 'getUser', 'getClaims', 'getSession', 'getServerSession', 'unstable_getServerSession', 'getToken', 'currentUser', 'getCurrentUser', 'getCurrentSession', 'useSession',
    'get(Server|Current|SignedIn|LoggedIn|Active)?(User|Session|Auth|Token)(Id|Role|OrThrow|OrRedirect|OrNull|FromRequest|FromCookies?|FromHeaders?)?',
    '(validate|verify|check|require|ensure|assert|protect)(Server|Current|Signed[iI]n|LoggedIn|Active|Valid)?(Auth|Authenticated|Authentication|Authorization|Authorized|Session|User|UserId|Admin|Role|Roles|Permission|Permissions|Access|Member|Membership|Owner|Login|Token|Jwt|JWT|Signature|Webhook|ApiKey|Secret)(?!Input|Data|Schema|Form|Email|Name|Exists)([A-Z]\\w*)?',
    'is(Admin|Authenticated|Authorized|LoggedIn|SignedIn|Owner|Member)\\w*', 'has(Permission|Role|Access)\\w*', 'can(Access|Edit|View|Delete|Manage|Update)\\w*', 'authorize\\w*', 'authenticate\\w*',
    'protect', 'jwtVerify', 'verifyIdToken', 'constructEvent(Async)?', 'timingSafeEqual', 'verifySignature\\w*', 'verifyAuthenticityToken',
  ].join('|') + ')$')

/** These stop the caller by themselves, so their result can be ignored. */
export const STOPS = /^(require|ensure|assert|protect|authorize|constructEvent|verify|validate|check)/

/** `authedAction.action(...)`, `withAuth(...)`, `protectedProcedure` */
export const WRAPPER = /(^with|^)(\w*[a-z])?(auth|authed|authenticated|protected|private|admin|secure|secured|session|user)(ed)?(action|procedure|route|handler|client|required)?$/i

const DATABASE = /^(prisma|db|database|sql|knex|supabase\w*|admin|adminClient|client|pool|conn|connection|mongoose|collection|drizzle|kysely|firestore|tx|convex|redis|kv)$/i
const WRITES = /^(create|createMany|createManyAndReturn|update|updateMany|updateOne|delete|deleteMany|deleteOne|deleteFrom|destroy|upsert|insert|insertOne|insertMany|insertInto|updateTable|replaceOne|save|remove|add|set|setDoc|addDoc|updateDoc|deleteDoc|\$executeRaw|\$executeRawUnsafe|increment|incr|del)$/
const READS = /^(findMany|findFirst|findUnique|findUniqueOrThrow|findFirstOrThrow|find|findOne|select|selectFrom|query|get|getDoc|getDocs|count|aggregate|\$queryRaw|\$queryRawUnsafe|rpc)$/

/**
 * What a call does, judged by the names in it: `prisma.order.delete` → "deletes from the database".
 * @param {string[]} chain the names from left to right, calls included: supabase.from().insert → ["supabase", "from", "insert"]
 * @returns {{ text: string, weight: number, supabase: boolean } | null}
 */
export function effectOf(chain) {
  const last = chain.at(-1) ?? ''
  const root = chain[0]
  const supabase = /supabase/i.test(root) || (chain.includes('from') && chain.length > 2 && !/^(array|object|buffer|drizzle|db)$/i.test(root))
  const data = DATABASE.test(root) || DATABASE.test(chain[1] ?? '') || supabase
  if (chain.includes('admin') && /deleteUser|updateUserById|createUser|generateLink|listUsers/.test(last)) return { text: 'manages user accounts', weight: 3, supabase: false }
  if (data && WRITES.test(last) && chain.length > 1) return { text: /^(delete|del|destroy|remove)/i.test(last) ? 'deletes data' : 'writes data', weight: 3, supabase }
  if (/^stripe$/i.test(root) && /^(create|update|cancel|refund|del|confirm|capture)$/.test(last)) return { text: 'moves money through Stripe', weight: 3, supabase: false }
  if ((/^(resend|sendgrid|sgMail|postmark|mailer|transporter|twilio)$/i.test(root) && /^(send|sendMail|sendEmail|create|sendMultiple)$/.test(last)) || /^send(Mail|Email|Sms|SMS|Message|Notification)\w*$/.test(last)) return { text: 'sends messages', weight: 3, supabase: false }
  if (/^(generateText|streamText|generateObject|streamObject|embed|embedMany|generateImage|experimental_generateImage)$/.test(last) || (/^(openai|anthropic|ai|genAI|replicate|groq|mistral)$/i.test(root) && /^(create|generateContent|run|stream|generate|parse)$/.test(last))) return { text: 'spends AI credits', weight: 2, supabase: false }
  if (/^(writeFile|writeFileSync|unlink|unlinkSync|rm|rmSync|appendFile|exec|execSync|spawn)$/.test(last) && (chain.length === 1 || /^(fs|fsp|child_process|promises)$/.test(root))) return { text: /exec|spawn/.test(last) ? 'runs a command' : 'changes files', weight: 3, supabase: false }
  if (/^(revalidatePath|revalidateTag|updateTag)$/.test(last)) return { text: 'clears the cache', weight: 0, supabase: false }
  if (data && READS.test(last) && chain.length > 1) return { text: 'reads data', weight: 1, supabase }
  return null
}
