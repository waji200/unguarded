import { requireStaff } from './auth'

export const staffAction = <T,>(run: () => Promise<T>) => async () => {
  await requireStaff()
  return run()
}
