// Standard class fee defaults used by student and fee-plan forms. No student records are stored in this module.
export const STANDARD_CLASS_FEES: Record<string, number> = {
  "Nursery": 30000,
  "NURSERY": 30000,
  "NUR": 30000,
  "PRE-KG": 30000,
  "LKG": 31200,
  "L.K.G": 31200,
  "PP1": 31200,
  "PP-1": 31200,
  "UKG": 32400,
  "U.K.G": 32400,
  "PP2": 32400,
  "PP-2": 32400,
  "Class 1": 34800,
  "1": 34800,
  "1st": 34800,
  "I": 34800,
  "Class I": 34800,
  "Grade 1": 34800,
  "Class 2": 36000,
  "2": 36000,
  "2nd": 36000,
  "II": 36000,
  "Class II": 36000,
  "Grade 2": 36000,
  "Class 3": 37200,
  "3": 37200,
  "3rd": 37200,
  "III": 37200,
  "Class III": 37200,
  "Grade 3": 37200,
  "Class 4": 38400,
  "4": 38400,
  "4th": 38400,
  "IV": 38400,
  "Class IV": 38400,
  "Grade 4": 38400,
  "Class 5": 39600,
  "5": 39600,
  "5th": 39600,
  "V": 39600,
  "Class V": 39600,
  "Grade 5": 39600,
  "Class 6": 42000,
  "6": 42000,
  "6th": 42000,
  "VI": 42000,
  "Class VI": 42000,
  "Grade 6": 42000,
  "Class 7": 43200,
  "7": 43200,
  "7th": 43200,
  "VII": 43200,
  "Class VII": 43200,
  "Grade 7": 43200,
  "Class 8": 44400,
  "8": 44400,
  "8th": 44400,
  "VIII": 44400,
  "Class VIII": 44400,
  "Grade 8": 44400,
  "Class 9": 45600,
  "9": 45600,
  "9th": 45600,
  "IX": 45600,
  "Class IX": 45600,
  "Grade 9": 45600,
  "Class 10": 48000,
  "10": 48000,
  "10th": 48000,
  "X": 48000,
  "Class X": 48000,
  "Grade 10": 48000
};

export function lookupStandardClassFee(className: string): number {
  if (!className) return 30000;
  const direct = STANDARD_CLASS_FEES[className];
  if (direct !== undefined) return direct;
  const upper = className.trim().toUpperCase();
  if (STANDARD_CLASS_FEES[upper] !== undefined) return STANDARD_CLASS_FEES[upper];
  const cleaned = className.trim().replace(/^Class\s*/i, '').replace(/^Grade\s*/i, '').trim();
  if (STANDARD_CLASS_FEES[cleaned] !== undefined) return STANDARD_CLASS_FEES[cleaned];
  const cleanedUpper = cleaned.toUpperCase();
  if (STANDARD_CLASS_FEES[cleanedUpper] !== undefined) return STANDARD_CLASS_FEES[cleanedUpper];
  return 30000;
}
