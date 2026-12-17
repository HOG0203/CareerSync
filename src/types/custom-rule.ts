export type MainCategory =
  | 'major'
  | 'class_info'
  | 'course'
  | 'current_course'
  | 'aspiration'
  | 'status'
  | 'company'
  | 'company_type'
  | 'training'
  | 'cert'
  | 'cert_count'
  | 'rank'
  | 'attendance'
  | 'military'
  | 'region'
  | 'middle_school'
  | 'remarks';

export type ConditionOperator =
  | 'in'
  | 'not_in'
  | 'contains'
  | 'not_contains'
  | 'is_empty'
  | 'is_not_empty'
  | 'eq'
  | 'gte'
  | 'lte'
  | 'gt'
  | 'lt'
  | 'between'
  | 'any'
  | 'all'
  | 'none';

export interface ConditionItem {
  id: string;
  mainCategory: MainCategory;
  subType: string;
  operator?: ConditionOperator;
  value: string;
  valueTo?: string;
}

export interface CustomRule {
  operator: 'AND' | 'OR';
  conditions: ConditionItem[];
  presetName?: string;
}

export interface PresetItem {
  id: string;
  name: string;
  rule: CustomRule;
}
