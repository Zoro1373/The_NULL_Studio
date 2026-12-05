import type { WorkflowTemplate } from '../workflow/generator';

export const TEMPLATES_GALLERY: Record<string, WorkflowTemplate> = {
  brainstorming: {
    title: 'Collaborative Brainstorming Board',
    description: 'Divergent idea generation across 4 themed quadrants with voting dots',
    category: 'Ideation',
    nodes: [
      { type: 'rectangle', title: 'Theme 1: Core Features', color: '#bfdbfe', x: -350, y: -200, w: 260, h: 60 },
      { type: 'sticky', title: 'Agent workflow automation engine', color: '#bfdbfe', x: -350, y: -120, w: 260, h: 100 },
      { type: 'sticky', title: 'Local-first offline CRDT sync without lag', color: '#bfdbfe', x: -350, y: 0, w: 260, h: 100 },

      { type: 'rectangle', title: 'Theme 2: Developer Experience', color: '#bbf7d0', x: -50, y: -200, w: 260, h: 60 },
      { type: 'sticky', title: '1-click dead letter queue replay', color: '#bbf7d0', x: -50, y: -120, w: 260, h: 100 },
      { type: 'sticky', title: 'Spatial indexing for 10,000+ nodes', color: '#bbf7d0', x: -50, y: 0, w: 260, h: 100 },

      { type: 'rectangle', title: 'Theme 3: Usability', color: '#fef08a', x: 250, y: -200, w: 260, h: 60 },
      { type: 'sticky', title: 'Interactive conflict badges with rollback', color: '#fef08a', x: 250, y: -120, w: 260, h: 100 },
      { type: 'sticky', title: 'Guided presentation mode from board frames', color: '#fef08a', x: 250, y: 0, w: 260, h: 100 },

      { type: 'rectangle', title: 'Theme 4: Security & Ops', color: '#fbcfe8', x: 550, y: -200, w: 260, h: 60 },
      { type: 'sticky', title: 'Server-side RBAC and room invitations', color: '#fbcfe8', x: 550, y: -120, w: 260, h: 100 },
      { type: 'sticky', title: 'Durable snapshot backups to disk', color: '#fbcfe8', x: 550, y: 0, w: 260, h: 100 }
    ],
    connections: []
  },

  swot: {
    title: 'SWOT Analysis Matrix',
    description: 'Strengths, Weaknesses, Opportunities, and Threats strategic assessment',
    category: 'Strategy',
    nodes: [
      { type: 'rectangle', title: 'Strengths (Internal)', color: '#bbf7d0', x: -300, y: -160, w: 320, h: 60 },
      { type: 'sticky', title: '• Proven 60 FPS rendering\n• Yjs character-level Y.Text\n• Instant offline resilience', color: '#bbf7d0', x: -300, y: -80, w: 320, h: 140 },

      { type: 'rectangle', title: 'Weaknesses (Internal)', color: '#fef08a', x: 60, y: -160, w: 320, h: 60 },
      { type: 'sticky', title: '• Memory footprint on 10k items\n• Upstream AI token rate limits\n• WebRTC signaling overhead', color: '#fef08a', x: 60, y: -80, w: 320, h: 140 },

      { type: 'rectangle', title: 'Opportunities (External)', color: '#bfdbfe', x: -300, y: 100, w: 320, h: 60 },
      { type: 'sticky', title: '• Enterprise team whiteboarding\n• Mission-critical DevOps pipelines\n• Education & remote workshops', color: '#bfdbfe', x: -300, y: 180, w: 320, h: 140 },

      { type: 'rectangle', title: 'Threats (External)', color: '#fca5a5', x: 60, y: 100, w: 320, h: 60 },
      { type: 'sticky', title: '• Browser storage quota limits\n• Network firewalls blocking WS\n• Concurrent edit chaos', color: '#fca5a5', x: 60, y: 180, w: 320, h: 140 }
    ],
    connections: []
  },

  business_model: {
    title: 'Business Model Canvas',
    description: '9 key building blocks of a sustainable enterprise software product',
    category: 'Strategy',
    nodes: [
      { type: 'rectangle', title: 'Key Partners', color: '#bfdbfe', x: -500, y: -120, w: 220, h: 50 },
      { type: 'sticky', title: 'Cloud providers, AI API providers, Payment gateways', color: '#bfdbfe', x: -500, y: -50, w: 220, h: 120 },

      { type: 'rectangle', title: 'Key Activities', color: '#bbf7d0', x: -260, y: -120, w: 220, h: 50 },
      { type: 'sticky', title: 'Engine development, CRDT testing, security audits', color: '#bbf7d0', x: -260, y: -50, w: 220, h: 120 },

      { type: 'rectangle', title: 'Value Propositions', color: '#fef08a', x: -20, y: -120, w: 240, h: 50 },
      { type: 'sticky', title: 'Offline-first collaboration where zero work is lost, plus workflow execution', color: '#fef08a', x: -20, y: -50, w: 240, h: 120 },

      { type: 'rectangle', title: 'Customer Segments', color: '#fbcfe8', x: 240, y: -120, w: 220, h: 50 },
      { type: 'sticky', title: 'Engineering squads, Product managers, Distributed teams', color: '#fbcfe8', x: 240, y: -50, w: 220, h: 120 },

      { type: 'rectangle', title: 'Revenue Streams', color: '#ddd6fe', x: 480, y: -120, w: 220, h: 50 },
      { type: 'sticky', title: 'Team SaaS seats, Enterprise self-hosted relays, API compute', color: '#ddd6fe', x: 480, y: -50, w: 220, h: 120 }
    ],
    connections: []
  },

  kanban: {
    title: 'Team Kanban Sprint Board',
    description: 'Visual workflow tracking across Backlog, In Progress, Review, and Done',
    category: 'Project Management',
    nodes: [
      { type: 'rectangle', title: 'Backlog (3)', color: '#64748b', x: -450, y: -140, w: 240, h: 50 },
      { type: 'sticky', title: 'Design dark/light theme switcher', color: '#f1f5f9', x: -450, y: -70, w: 240, h: 90 },
      { type: 'sticky', title: 'Add PDF vector export engine', color: '#f1f5f9', x: -450, y: 40, w: 240, h: 90 },

      { type: 'rectangle', title: 'In Progress (2)', color: '#3b82f6', x: -180, y: -140, w: 240, h: 50 },
      { type: 'sticky', title: 'Spatial indexing with R-tree algorithm', color: '#bfdbfe', x: -180, y: -70, w: 240, h: 90 },
      { type: 'sticky', title: 'Real-time voting session overlay', color: '#bfdbfe', x: -180, y: 40, w: 240, h: 90 },

      { type: 'rectangle', title: 'In Review (1)', color: '#f59e0b', x: 90, y: -140, w: 240, h: 50 },
      { type: 'sticky', title: 'Multi-select rubberband marquee', color: '#fef08a', x: 90, y: -70, w: 240, h: 90 },

      { type: 'rectangle', title: 'Done (3)', color: '#10b981', x: 360, y: -140, w: 240, h: 50 },
      { type: 'sticky', title: 'Nested Y.Text character diff merging', color: '#bbf7d0', x: 360, y: -70, w: 240, h: 90 },
      { type: 'sticky', title: 'User-isolated undo/redo manager', color: '#bbf7d0', x: 360, y: 40, w: 240, h: 90 }
    ],
    connections: []
  },

  user_journey: {
    title: 'User Journey Map',
    description: 'Stage-by-stage user experience mapping with thoughts, touchpoints, and pain points',
    category: 'Product Design',
    nodes: [
      { type: 'rectangle', title: 'Stage 1: Discovery', color: '#bfdbfe', x: -400, y: -120, w: 220, h: 60 },
      { type: 'sticky', title: 'Discovers NullStudio link on GitHub. Tests offline demo.', color: '#bfdbfe', x: -400, y: -40, w: 220, h: 100 },

      { type: 'rectangle', title: 'Stage 2: Onboarding', color: '#bbf7d0', x: -150, y: -120, w: 220, h: 60 },
      { type: 'sticky', title: 'Installs native PWA app in 1 click. Creates sticky notes with colleagues.', color: '#bbf7d0', x: -150, y: -40, w: 220, h: 100 },

      { type: 'rectangle', title: 'Stage 3: Deep Work', color: '#fef08a', x: 100, y: -120, w: 220, h: 60 },
      { type: 'sticky', title: 'Loses Wi-Fi on flight. Edits canvas seamlessly; syncs instantly upon landing.', color: '#fef08a', x: 100, y: -40, w: 220, h: 100 },

      { type: 'rectangle', title: 'Stage 4: Automation', color: '#ddd6fe', x: 350, y: -120, w: 230, h: 60 },
      { type: 'sticky', title: 'Turns brainstorming diagrams into live webhook workflows with Dead-Letter replaying.', color: '#ddd6fe', x: 350, y: -40, w: 230, h: 100 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 2 },
      { fromIndex: 2, toIndex: 4 },
      { fromIndex: 4, toIndex: 6 }
    ]
  },

  mind_map: {
    title: 'Product Strategy Mind Map',
    description: 'Hierarchical tree diagram centered on product vision and branched initiatives',
    category: 'Ideation',
    nodes: [
      { type: 'circle', title: 'Collaborative Workspace', color: '#fbcfe8', x: -80, y: 0, w: 180, h: 180 },

      { type: 'rectangle', title: 'Real-Time Sync Engine', color: '#bfdbfe', x: -380, y: -160, w: 230, h: 80 },
      { type: 'sticky', title: 'CRDT convergence & Y.Text', color: '#bfdbfe', x: -380, y: -60, w: 230, h: 70 },

      { type: 'rectangle', title: 'Workflow Automation', color: '#bbf7d0', x: 200, y: -160, w: 230, h: 80 },
      { type: 'sticky', title: 'DAG execution & DLQ replay', color: '#bbf7d0', x: 200, y: -60, w: 230, h: 70 },

      { type: 'rectangle', title: 'Enterprise Security', color: '#fef08a', x: -380, y: 160, w: 230, h: 80 },
      { type: 'sticky', title: 'RBAC, room tokens, backups', color: '#fef08a', x: -380, y: 260, w: 230, h: 70 },

      { type: 'rectangle', title: 'Canvas Intelligence', color: '#ddd6fe', x: 200, y: 160, w: 230, h: 80 },
      { type: 'sticky', title: 'Summaries, clustering, tasks', color: '#ddd6fe', x: 200, y: 260, w: 230, h: 70 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 1 },
      { fromIndex: 1, toIndex: 2 },
      { fromIndex: 0, toIndex: 3 },
      { fromIndex: 3, toIndex: 4 },
      { fromIndex: 0, toIndex: 5 },
      { fromIndex: 5, toIndex: 6 },
      { fromIndex: 0, toIndex: 7 },
      { fromIndex: 7, toIndex: 8 }
    ]
  },

  flowchart: {
    title: 'Standard Decision Flowchart',
    description: 'Process diagram with start, decision conditions, and outcome paths',
    category: 'Engineering',
    nodes: [
      { type: 'circle', title: 'Start: User Action', color: '#bbf7d0', x: -300, y: 0, w: 140, h: 140 },
      { type: 'rectangle', title: 'Check Network Online?', color: '#fef08a', x: -80, y: 25, w: 210, h: 90 },
      { type: 'sticky', title: 'Sync to WebSocket Relay', color: '#bfdbfe', x: 220, y: -80, w: 220, h: 90 },
      { type: 'sticky', title: 'Buffer in IndexedDB Storage', color: '#fed7aa', x: 220, y: 130, w: 220, h: 90 },
      { type: 'rectangle', title: 'Deterministic Convergence', color: '#bbf7d0', x: 520, y: 25, w: 230, h: 90 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 1 },
      { fromIndex: 1, toIndex: 2, label: 'online == true' },
      { fromIndex: 1, toIndex: 3, label: 'online == false' },
      { fromIndex: 2, toIndex: 4 },
      { fromIndex: 3, toIndex: 4, label: 'on reconnect' }
    ]
  },

  architecture: {
    title: 'Distributed System Architecture',
    description: 'Clients, WebSocket gateway, CRDT state storage, and external integrations',
    category: 'Engineering',
    nodes: [
      { type: 'rectangle', title: 'Client A (Browser / PWA)', color: '#bfdbfe', x: -450, y: -80, w: 220, h: 90 },
      { type: 'rectangle', title: 'Client B (Mobile / Peer)', color: '#fbcfe8', x: -450, y: 100, w: 220, h: 90 },
      { type: 'rectangle', title: 'Node.js Relay Server (Port 3000)', color: '#fef08a', x: -140, y: 10, w: 260, h: 100 },
      { type: 'sticky', title: 'Disk Backups & Snapshots', color: '#bbf7d0', x: 200, y: -80, w: 230, h: 90 },
      { type: 'sticky', title: 'External Webhooks & Slack', color: '#fed7aa', x: 200, y: 100, w: 230, h: 90 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 2, label: 'WebSocket' },
      { fromIndex: 1, toIndex: 2, label: 'WebSocket' },
      { fromIndex: 2, toIndex: 3, label: 'Journal Persistence' },
      { fromIndex: 2, toIndex: 4, label: 'HTTP Dispatches' }
    ]
  },

  roadmap: {
    title: 'Product Roadmap 2026',
    description: 'Quarterly milestone milestones across Q1, Q2, Q3, and Q4',
    category: 'Product Design',
    nodes: [
      { type: 'rectangle', title: 'Q1: Core CRDT & Offline', color: '#bfdbfe', x: -450, y: -100, w: 230, h: 60 },
      { type: 'sticky', title: '• Nested Y.Map schema\n• Character diff merging\n• 60 FPS optimistic drag', color: '#bfdbfe', x: -450, y: -30, w: 230, h: 120 },

      { type: 'rectangle', title: 'Q2: Synthesis & Workflows', color: '#bbf7d0', x: -180, y: -100, w: 230, h: 60 },
      { type: 'sticky', title: '• Structured generation\n• Live node runner\n• Persistent DLQ replay', color: '#bbf7d0', x: -180, y: -30, w: 230, h: 120 },

      { type: 'rectangle', title: 'Q3: Enterprise Scale', color: '#fef08a', x: 90, y: -100, w: 230, h: 60 },
      { type: 'sticky', title: '• Multi-room RBAC\n• E2E encryption keys\n• Server snapshot journal', color: '#fef08a', x: 90, y: -30, w: 230, h: 120 },

      { type: 'rectangle', title: 'Q4: 10,000+ Scalability', color: '#ddd6fe', x: 360, y: -100, w: 230, h: 60 },
      { type: 'sticky', title: '• Spatial grid index\n• OffscreenCanvas worker\n• Vector PDF export', color: '#ddd6fe', x: 360, y: -30, w: 230, h: 120 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 2 },
      { fromIndex: 2, toIndex: 4 },
      { fromIndex: 4, toIndex: 6 }
    ]
  },

  sprint_planning: {
    title: 'Sprint Planning & Estimation',
    description: 'Story point estimations, sprint goals, and resource commitments',
    category: 'Project Management',
    nodes: [
      { type: 'rectangle', title: 'Sprint 24 Goal', color: '#bfdbfe', x: -300, y: -140, w: 600, h: 50 },
      { type: 'sticky', title: 'Deliver production-grade AI canvas with genuine dead-letter recovery and multi-selection.', color: '#bfdbfe', x: -300, y: -80, w: 600, h: 80 },

      { type: 'sticky', title: 'Task 1: Multi-select marquee & alignment [3 pts]', color: '#bbf7d0', x: -300, y: 30, w: 280, h: 90 },
      { type: 'sticky', title: 'Task 2: Real-time team voting engine [2 pts]', color: '#fef08a', x: 20, y: 30, w: 280, h: 90 },
      { type: 'sticky', title: 'Task 3: Object-level comments with replies [3 pts]', color: '#fed7aa', x: -300, y: 140, w: 280, h: 90 },
      { type: 'sticky', title: 'Task 4: Server snapshot backup recovery [2 pts]', color: '#ddd6fe', x: 20, y: 140, w: 280, h: 90 }
    ],
    connections: []
  },

  incident: {
    title: 'Incident Response & Escalation',
    description: 'PagerDuty alert, Datadog metric verification, On-Call SMS paging, Jira ticket',
    category: 'DevOps / Reliability',
    nodes: [
      { type: 'rectangle', title: 'Trigger: Datadog Alert P0 Latency > 500ms', color: '#fca5a5', x: -360, y: -40, w: 240, h: 90 },
      { type: 'sticky', title: 'Step 1: Page On-Call Primary via Twilio SMS', color: '#fed7aa', x: -70, y: -40, w: 230, h: 90 },
      { type: 'rectangle', title: 'Step 2: Capture Heap Snapshot & CPU Profile', color: '#ddd6fe', x: 210, y: -40, w: 230, h: 90 },
      { type: 'sticky', title: 'Step 3: Create Incident Ticket in Jira', color: '#bfdbfe', x: 490, y: -40, w: 220, h: 90 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 1 },
      { fromIndex: 1, toIndex: 2 },
      { fromIndex: 2, toIndex: 3 }
    ]
  },

  onboarding: {
    title: 'Customer Onboarding Pipeline',
    description: 'Webhook listener, database insertion, welcome email, and Slack alert',
    category: 'SaaS Automation',
    nodes: [
      { type: 'rectangle', title: 'Trigger: POST /webhook/signup', color: '#bfdbfe', x: -380, y: -40, w: 220, h: 90 },
      { type: 'sticky', title: 'Step 1: Insert user into PostgreSQL', color: '#bbf7d0', x: -110, y: -40, w: 220, h: 90 },
      { type: 'rectangle', title: 'Step 2: Send Welcome Email via SendGrid', color: '#fef08a', x: 160, y: -40, w: 230, h: 90 },
      { type: 'sticky', title: 'Step 3: Post announcement to #growth in Slack', color: '#fbcfe8', x: 440, y: -40, w: 240, h: 90 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 1 },
      { fromIndex: 1, toIndex: 2 },
      { fromIndex: 2, toIndex: 3 }
    ]
  },

  payment: {
    title: 'Payment Webhook & Receipt Automation',
    description: 'Stripe charge success, invoice generation, Google Sheet append, email receipt',
    category: 'Fintech / Billing',
    nodes: [
      { type: 'rectangle', title: '💳 Trigger: Stripe payment_intent.succeeded', color: '#bbf7d0', x: -360, y: -40, w: 240, h: 90 },
      { type: 'sticky', title: '📄 Step 1: Generate PDF Invoice & S3 Upload', color: '#fef08a', x: -70, y: -40, w: 230, h: 90 },
      { type: 'rectangle', title: '📊 Step 2: Append row to Q4 Financial Sheet', color: '#bfdbfe', x: 210, y: -40, w: 230, h: 90 },
      { type: 'sticky', title: '📧 Step 3: Email Tax Receipt to Buyer', color: '#fbcfe8', x: 490, y: -40, w: 220, h: 90 }
    ],
    connections: [
      { fromIndex: 0, toIndex: 1 },
      { fromIndex: 1, toIndex: 2 },
      { fromIndex: 2, toIndex: 3 }
    ]
  }
};
