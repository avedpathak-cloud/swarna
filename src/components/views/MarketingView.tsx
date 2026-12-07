import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { getStatusTone, SegmentedTabs, StatusText } from '../ui/Primitives';

type MktTab = 'campaigns' | 'templates' | 'logs' | 'consents';

export const MarketingView: React.FC = () => {
  const { workspace, apiRequest, refreshWorkspace, notify } = useErp();
  const [tab, setTab] = useState<MktTab>('campaigns');
  const [selectedTpl, setSelectedTpl] = useState(workspace?.messageTemplates[0]?.id || '');
  const [customBody, setCustomBody] = useState(workspace?.messageTemplates[0]?.body || '');
  const [selectedTag, setSelectedTag] = useState('ALL');

  if (!workspace) return null;

  const recipients = workspace.customers.filter((c) => selectedTag === 'ALL' || c.tags.includes(selectedTag));

  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = workspace.messageTemplates.find((t) => t.id === selectedTpl);
    try {
      await apiRequest('/api/v1/marketing/send', {
        method: 'POST',
        body: JSON.stringify({
          customerIds: recipients.map((r) => r.id),
          templateName: tpl?.name || 'Custom Campaign',
          messageBody: customBody,
          channel: 'WhatsApp',
          campaignId: `camp-${Date.now()}`,
        }),
      });
      await refreshWorkspace();
      setTab('logs');
      notify('success', `Campaign processed for ${recipients.length} recipient(s).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Campaign failed');
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'campaigns', label: 'Campaigns' },
          { id: 'templates', label: 'Templates', count: workspace.messageTemplates.length },
          { id: 'logs', label: 'Message Logs', count: workspace.messageLogs.length },
          { id: 'consents', label: 'Opt-In & Consents' },
        ]}
      />

      {tab === 'campaigns' && (
        <form onSubmit={handleLaunchCampaign} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4 text-xs max-w-2xl">
          <h2 className="text-sm font-semibold">Send WhatsApp Business Campaign</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Approved Template</span>
              <select
                value={selectedTpl}
                onChange={(e) => {
                  setSelectedTpl(e.target.value);
                  const t = workspace.messageTemplates.find((x) => x.id === e.target.value);
                  if (t) setCustomBody(t.body);
                }}
                className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
              >
                {workspace.messageTemplates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.category})</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Customer Segment</span>
              <select value={selectedTag} onChange={(e) => setSelectedTag(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="ALL">All Customers ({workspace.customers.length})</option>
                <option value="Bridal">Bridal</option>
                <option value="VIP">VIP</option>
                <option value="Wholesale">Wholesale</option>
              </select>
            </label>
          </div>
          <textarea rows={3} value={customBody} onChange={(e) => setCustomBody(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer">
            <Send className="w-3.5 h-3.5" />
            <span>Send to {recipients.length} Customers</span>
          </button>
        </form>
      )}

      {tab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {workspace.messageTemplates.map((t) => (
            <div key={t.id} className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs space-y-2">
              <div className="flex justify-between font-semibold">
                <span>{t.name}</span>
                <StatusText status={t.approvalStatus} tone="success" />
              </div>
              <div className="text-stone-500">{t.category}</div>
              <p className="p-2.5 rounded bg-stone-50 dark:bg-stone-800/50 text-stone-700 dark:text-stone-300">{t.body}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'logs' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Time</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Template</th>
                <th className="p-3">Message</th>
                <th className="p-3">Delivery Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.messageLogs.map((m) => (
                <tr key={m.id}>
                  <td className="p-3 font-mono text-stone-500">{new Date(m.createdAt).toLocaleString('en-IN')}</td>
                  <td className="p-3 font-medium">{m.customerName} <span className="font-mono text-stone-500">{m.mobile}</span></td>
                  <td className="p-3">{m.templateName}</td>
                  <td className="p-3 max-w-md truncate">{m.messageBody}</td>
                  <td className="p-3"><StatusText status={m.status} tone={getStatusTone(m.status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'consents' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Customer</th>
                <th className="p-3">Mobile</th>
                <th className="p-3">WhatsApp Consent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.customers.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-medium">{c.name}</td>
                  <td className="p-3 font-mono">{c.mobile}</td>
                  <td className="p-3"><StatusText status={c.whatsappOptIn ? 'Opted In' : 'Opted Out'} tone={c.whatsappOptIn ? 'success' : 'danger'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
