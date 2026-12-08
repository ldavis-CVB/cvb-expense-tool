export const config = {
  api: {
    bodyParser: {
      sizeLimit: '20mb',
    },
  },
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { action, data, mediaType } = req.body;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured' });


  let claudeBody;
  if (action === 'extract-multi') {
    const pages = req.body.pages || [];
    claudeBody = {
      model: 'claude-sonnet-5-5',
      max_tokens: 1024,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: [
        ...pages.map(p => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p } })),
        { type: 'text', text: 'These are pages from a scanned PDF. Use your best judgment to identify how many SEPARATE receipts or invoices are in this document — a single receipt may span multiple pages, and not every page break means a new receipt. Return ONLY a JSON array, one object per distinct receipt, no markdown:\n[{"date":"MM/DD/YYYY","vendor":"merchant name","description":"brief description","amount":0.00},...]' }
      ]}]
    };
  } else if (action === 'extract-text') {
    claudeBody = {
      model: 'claude-haiku-5-5',
      max_tokens: 512,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: [
        { type: 'text', text: `Extract receipt details from this email and return ONLY valid JSON, no markdown: {"date":"MM/DD/YYYY","vendor":"merchant name","description":"brief description","amount":0.00}. Use null if not found.\n\nEmail content:\n${data || req.body.text}` }
      ]}]
    };
  } else if (action === 'test') {
    claudeBody = {
      model: 'claude-haiku-5-5',
      max_tokens: 10,
      messages: [{ role: 'user', content: 'Hi' }]
    };
  } else {
    const isPDF = mediaType === 'application/pdf';
    claudeBody = {
      model: 'claude-haiku-5-5',
      max_tokens: 512,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: [
        isPDF
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
          : { type: 'image',    source: { type: 'base64', media_type: mediaType,          data } },
        { type: 'text', text: 'Extract from this receipt and return ONLY valid JSON, no markdown: {"date":"MM/DD/YYYY","vendor":"merchant name","description":"brief description","amount":0.00}. Use null if not found.' }
      ]}]
    };
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify(claudeBody)
    });

    const result = await response.json();

    if (!response.ok) {
      const errType = result.error?.type || 'unknown';
      const errMsg  = result.error?.message || `API error`;
      const full    = `[${response.status} ${errType}] ${errMsg}`;
      return res.status(response.status).json({ error: full });
    }

    if (action === 'test') return res.status(200).json({ status: 'ok' });

    const textBlock = result.content.find(b => b.type === 'text');
    if (!textBlock) return res.status(500).json({ error: 'No text in response' });
    const text = textBlock.text.replace(/^```[a-z]*\n?/i, '').replace(/```$/, '').trim();
    return res.status(200).send(text);

  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
