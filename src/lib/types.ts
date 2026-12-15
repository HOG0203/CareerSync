export type StudentEmploymentData = {
  id: string;
  student_id?: string;
  student_name: string;

  phone_number?: string;
  graduation_year?: number;
  major?: string;
  class_info?: string;
  student_number?: string;
  is_desiring_employment?: string;
  employment_status?: string;
  company_type?: string;
  business_type?: string;
  company?: string;
  has_field_training?: string;
  latest_training_order?: number | string;
  latest_training_company?: string;
  start_date?: string;
  end_date?: string;
  training_stipend_status?: string;
  is_hiring_conversion?: string;
  conversion_date?: string;
  is_returned?: string;
  return_to_school_reason?: string;
  return_reason?: string;
  remarks?: string;
  certificates?: string[];
  career_aspiration?: string;
  military_status?: string;
  shoe_size?: string;
  top_size?: string;
  personal_remarks?: string;
  career_course?: string;
  university_name?: string;
  university_department?: string;
  university_major_match?: string;
  labor_education_status?: string;
  special_notes?: string;
  desired_work_area?: string;
  teacher_name?: string;
  grade?: number;
  middle_school?: string;
  admission_rank_percentile?: number | string;
  admission_type?: string;
  training_records?: FieldTrainingRecord[];
  employment_histories?: any[];
  is_extra_emp?: boolean;
  original_student_id?: string;
  employment_order?: number;
};

export type FieldTrainingRecord = {
  id: string;
  student_id: string;
  training_order: number;
  company: string;
  start_date?: string;
  end_date?: string;
  stipend_status?: 'O' | 'X';
  hiring_status?: '진행중' | '채용전환' | '복교';
  conversion_date?: string;
  return_reason?: string;
  updated_at?: string;
};

export const BUSINESS_TYPE_OPTIONS = [
  { label: '취업', value: '취업' },
  { label: '채용진행중', value: '채용진행중' },
  { label: '현장실습중', value: '현장실습중' },
  { label: '도제OJT', value: '도제OJT' },
  { label: '퇴사/포기', value: '퇴사/포기' },
  { label: '미취업', value: '미취업' },
  { label: '제외인정자', value: '제외인정자' },
  { label: '기타', value: '기타' },
] as const;

export const MAJOR_SORT_ORDER = [
  '자동화기계과',
  '친환경자동차과',
  '자동차기계과',
  '스마트공간과',
  '공간스마트운용과',
  '스마트융합건설과',
  '건설과',
  '스마트공간건축과',
  '스마트팩토리건축과',
  '스마트전기과',
  '전기과',
  '바이오화학과',
  '스마트화학공업과',
  '스마트융합섬유과',
  '토탈패션디자인과',
  '섬유소재과',
];
