export interface FinanceKnowledgeSource {id:string;title:string;url:string;principle:string}
export const financeKnowledgeSources: readonly FinanceKnowledgeSource[];
export function publicFinanceReading(text:string):FinanceKnowledgeSource[];
export function publicFinanceReadingContext(text:string,history?:readonly {role:string;text:string}[]):string;
