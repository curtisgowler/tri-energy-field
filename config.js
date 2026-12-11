/* Field app settings. CSS copy: change brand, name, colours, icons, API and tools (CSS never shows Tri). */
window.TE_FIELD = {
  brand: 'tri',
  name: 'Tri-Energy SMS',
  colours: { bg: '#232456', button: '#3D73B0' },
  api: 'https://www.tri-energy.ca/_functions/field',   // Wix http-function (backend/http-functions.js: post_field)
  smsUrl: 'https://www.tri-energy.ca/sms',
  // Tools on the home screen. offline:true = works with no signal (its embed is saved on the phone).
  tools: [
    { id: 'flha', title: 'FLHA', module: 'flha', offline: true },
    { id: 'inspections', title: 'Inspections', module: 'inspections', offline: true },
    { id: 'toolbox', title: 'Toolbox talk', module: 'toolbox', offline: true },
    { id: 'prelim', title: 'Incident report', module: 'incident', offline: true },
    { id: 'observation', title: 'Safety observation', module: 'observation', offline: true },
    { id: 'tickets', title: 'My tickets', module: 'training', offline: true },
    { id: 'erp', title: 'Emergency plans', module: 'erp', offline: true },
    { id: 'sds', title: 'SDS', module: 'sds', offline: true },
    { id: 'chat', title: 'Crew Chat', online: 'https://www.tri-energy.ca/crew-chat' },
    { id: 'assistant', title: 'Safety Assistant', online: 'https://www.tri-energy.ca/safety-assistant' }
  ]
};
