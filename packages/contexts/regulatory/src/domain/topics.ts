/** What a requirement is about, whichever market asks. Evidence that answers a topic for one market is offered for the others. */
export const topics = {
  description: 'Product and intended use', classification: 'Classification and route', general: 'General safety and performance', standards: 'Standards', specification: 'Technical requirements', risk: 'Risk management',
  design: 'Design and manufacturing', verification: 'Bench testing', biocompatibility: 'Biological safety', sterility: 'Sterility and shelf life', electrical: 'Electrical safety and EMC', software: 'Software and cybersecurity',
  usability: 'Usability', clinical: 'Clinical evidence', labelling: 'Label and instructions', identification: 'Unique device identification', quality_system: 'Quality management system', representative: 'Responsible people and representatives',
  approval: 'Way to the market', registration: 'Registration and listing', surveillance: 'Post-market surveillance', vigilance: 'Incidents, corrections and recalls',
} as const;
export type Topic = keyof typeof topics;
export const isTopic = (t: string): t is Topic => t in topics;
