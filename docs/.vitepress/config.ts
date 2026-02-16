import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'LIGHTMAN',
  description: 'Museum & Experience Center CMS — Documentation',
  base: '/docs/',
  ignoreDeadLinks: [
    /^https?:\/\/localhost/,
  ],

  head: [
    ['meta', { name: 'theme-color', content: '#3b82f6' }],
  ],

  themeConfig: {
    logo: undefined,
    siteTitle: 'LIGHTMAN Docs',

    nav: [
      { text: 'Guide', link: '/guide/' },
      {
        text: 'Components',
        items: [
          { text: 'CMS Server', link: '/server/' },
          { text: 'Admin UI', link: '/admin/' },
          { text: 'Display App', link: '/display/' },
          { text: 'Agent', link: '/agent/' },
        ],
      },
      { text: 'API Reference', link: '/api/' },
      {
        text: 'Resources',
        items: [
          { text: 'Security', link: '/security/' },
          { text: 'Troubleshooting', link: '/troubleshooting/' },
          { text: 'Reference', link: '/reference/changelog' },
          { text: 'Devices', link: '/devices/' },
        ],
      },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Getting Started',
          items: [
            { text: 'Overview', link: '/guide/' },
            { text: 'Prerequisites', link: '/guide/prerequisites' },
            { text: 'Quick Start', link: '/guide/quick-start' },
            { text: 'Project Structure', link: '/guide/project-structure' },
            { text: 'Environment Variables', link: '/guide/environment-variables' },
          ],
        },
      ],

      '/server/': [
        {
          text: 'CMS Server',
          items: [
            { text: 'Overview', link: '/server/' },
            { text: 'Installation', link: '/server/installation' },
            { text: 'Database', link: '/server/database' },
            { text: 'Configuration', link: '/server/configuration' },
            { text: 'Nginx', link: '/server/nginx' },
            { text: 'MQTT', link: '/server/mqtt' },
            { text: 'Backup & Restore', link: '/server/backup-restore' },
            { text: 'Services', link: '/server/services' },
          ],
        },
      ],

      '/admin/': [
        {
          text: 'Admin UI',
          items: [
            { text: 'Overview', link: '/admin/' },
            { text: 'Dashboard', link: '/admin/dashboard' },
            { text: 'Devices', link: '/admin/devices' },
            { text: 'Content', link: '/admin/content' },
            { text: 'Exhibitions', link: '/admin/exhibitions' },
            { text: 'Schedules', link: '/admin/schedules' },
            { text: 'Users & Roles', link: '/admin/users-roles' },
          ],
        },
      ],

      '/devices/': [
        {
          text: 'Device Setup',
          items: [
            { text: 'Overview', link: '/devices/' },
            { text: 'Registration', link: '/devices/registration' },
            { text: 'Provisioning', link: '/devices/provisioning' },
            { text: 'Samsung Tizen', link: '/devices/samsung-tizen' },
            { text: 'LG webOS', link: '/devices/lg-webos' },
            { text: 'Windows PC', link: '/devices/windows-pc' },
            { text: 'Raspberry Pi', link: '/devices/raspberry-pi' },
            { text: 'Projectors', link: '/devices/projectors' },
            { text: 'Samsung SSSP', link: '/devices/samsung-sssp' },
          ],
        },
      ],

      '/agent/': [
        {
          text: 'Agent',
          items: [
            { text: 'Overview', link: '/agent/' },
            { text: 'Installation', link: '/agent/installation' },
            { text: 'Configuration', link: '/agent/configuration' },
            { text: 'Commands', link: '/agent/commands' },
            { text: 'Health Monitoring', link: '/agent/health-monitoring' },
            { text: 'OTA Updates', link: '/agent/ota-updates' },
            { text: 'Kiosk Management', link: '/agent/kiosk-management' },
          ],
        },
      ],

      '/display/': [
        {
          text: 'Display App',
          items: [
            { text: 'Overview', link: '/display/' },
            { text: 'Templates', link: '/display/templates' },
            { text: 'Chromium Constraints', link: '/display/chromium-constraints' },
            { text: 'Offline Support', link: '/display/offline-support' },
            { text: 'MQTT Integration', link: '/display/mqtt-integration' },
          ],
        },
      ],

      '/api/': [
        {
          text: 'API Reference',
          items: [
            { text: 'Overview', link: '/api/' },
            { text: 'Authentication', link: '/api/auth' },
            { text: 'WebSockets', link: '/api/websockets' },
          ],
        },
        {
          text: 'Resources',
          items: [
            { text: 'Devices', link: '/api/devices' },
            { text: 'Content', link: '/api/content' },
            { text: 'Playlists', link: '/api/playlists' },
            { text: 'Exhibitions', link: '/api/exhibitions' },
            { text: 'Schedules', link: '/api/schedules' },
            { text: 'Sites', link: '/api/sites' },
            { text: 'Floors', link: '/api/floors' },
            { text: 'Groups', link: '/api/groups' },
            { text: 'Users', link: '/api/users' },
            { text: 'Apps', link: '/api/apps' },
          ],
        },
        {
          text: 'Operations',
          items: [
            { text: 'Alerts', link: '/api/alerts' },
            { text: 'Audit Logs', link: '/api/audit-logs' },
            { text: 'Lighting', link: '/api/lighting' },
            { text: 'Agent Commands', link: '/api/agent-commands' },
            { text: 'Agent Updates', link: '/api/agent-updates' },
            { text: 'Screenshots', link: '/api/screenshots' },
            { text: 'Device Logs', link: '/api/device-logs' },
            { text: 'Storage', link: '/api/storage' },
            { text: 'Health', link: '/api/health' },
          ],
        },
      ],

      '/security/': [
        {
          text: 'Security',
          items: [
            { text: 'Security Posture', link: '/security/' },
            { text: 'Deployment Hardening', link: '/security/deployment-hardening' },
          ],
        },
      ],

      '/troubleshooting/': [
        {
          text: 'Troubleshooting',
          items: [
            { text: 'Overview', link: '/troubleshooting/' },
            { text: 'Server Issues', link: '/troubleshooting/server-issues' },
            { text: 'Device Connectivity', link: '/troubleshooting/device-connectivity' },
            { text: 'Agent Issues', link: '/troubleshooting/agent-issues' },
            { text: 'Display Issues', link: '/troubleshooting/display-issues' },
            { text: 'Logs & Diagnostics', link: '/troubleshooting/logs-diagnostics' },
          ],
        },
      ],

      '/reference/': [
        {
          text: 'Reference',
          items: [
            { text: 'Known Issues', link: '/reference/known-issues' },
            { text: 'Database Schema', link: '/reference/database-schema' },
            { text: 'Changelog', link: '/reference/changelog' },
          ],
        },
      ],
    },

    search: {
      provider: 'local',
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/sagrkv/lightman-app01' },
    ],

    editLink: {
      pattern: 'https://github.com/sagrkv/lightman-app01/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'LIGHTMAN — Museum & Experience Center CMS',
      copyright: 'Built for Wipro',
    },

    outline: {
      level: [2, 3],
    },
  },
});
