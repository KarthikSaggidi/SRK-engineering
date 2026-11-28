import { defaultTemplate } from './defaults';
import type { TemplateConfig } from '@/types/domain';
export const srkForm22Id = 'srk-reference-form22a';
export function srkForm22Template(): TemplateConfig {
  return {
    ...defaultTemplate('FORM22'),
    layout: 'SRK_FORM22A',
    paper: 'A4',
    margin: 8,
    footer: '',
    fontSize: 14.05,
    accent: '#000000',
  };
}
