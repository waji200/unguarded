const client = (key?: string) => ({ from: (table: string) => ({ insert: async (row: object) => ({ key, table, row }) }) })

export const createClient = async () => client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
export const admin = client(process.env.SUPABASE_SERVICE_ROLE_KEY)
