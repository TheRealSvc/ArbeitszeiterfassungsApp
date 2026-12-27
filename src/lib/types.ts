export const ABSENCES = ['Vacation', 'Sick leave', 'Public holiday', 'Other leave'] as const
export type Absence = '' | (typeof ABSENCES)[number]

export interface Break { start: string; end: string } // 'HH:mm' or ''
export interface DayEntry {
  date: string // YYYY-MM-DD
  absence: Absence
  start: string
  end: string
  breaks: Break[] // up to 3
  comment: string
  homeOffice?: boolean // working day at home: no Strava logic, noted in Excel comment
}
export interface Settings { employee: string; manager: string }
export type MonthData = Record<string, DayEntry>

export const MAX_BREAKS = 3
export const emptyDay = (date: string): DayEntry => ({
  date, absence: '', start: '', end: '', breaks: [], comment: '',
})
