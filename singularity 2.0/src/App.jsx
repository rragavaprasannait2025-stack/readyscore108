import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  History,
  Hospital,
  MapPin,
  Play,
  Printer,
  RotateCcw,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import RouteMap from './components/RouteMap.jsx';

const SPECIALISTS = ['Cardiology', 'Trauma', 'Neurology', 'General Emergency'];

export default function App() {
  const [tab, setTab] = useState('dispatcher'); // 'dispatcher' | 'readiness'
  const [hospitals, setHospitals] = useState([]);
  const [ambulance, setAmbulance] = useState(null);

  // Emergency form
  const [caseSummary, setCaseSummary] = useState(
    '58M acute chest pain, diaphoresis, BP 90/60, suspected STEMI'
  );
  const [requiredCaps, setRequiredCaps] = useState(['Cardiology']);
  const [requireIcu, setRequireIcu] = useState(true);
  const [requireVent, setRequireVent] = useState(false);

  // Origin / Location state
  const [originLabel, setOriginLabel] = useState('Bandra/Khar (19.0544, 72.8402)');
  const [locating, setLocating] = useState(false);

  // Matching & Pre-alert state
  const [activeEmergency, setActiveEmergency] = useState(null);
  const [eligible, setEligible] = useState([]);
  const [excluded, setExcluded] = useState([]);
  const [selectedHospital, setSelectedHospital] = useState(null);
  const [activePreAlert, setActivePreAlert] = useState(null);
  const [auditLog, setAuditLog] = useState([]);

  // AI Handover Summary
  const [aiSummary, setAiSummary] = useState(null);
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [emergenciesHistory, setEmergenciesHistory] = useState([]);

  // Live ambulance simulation when confirmed
  useEffect(() => {
    if (activePreAlert?.decision !== 'accepted' || !selectedHospital || !ambulance) return;
    const interval = setInterval(() => {
      setAmbulance((prev) => {
        if (!prev) return prev;
        const dLat = selectedHospital.latitude - prev.latitude;
        const dLon = selectedHospital.longitude - prev.longitude;
        const dist = Math.hypot(dLat, dLon);
        if (dist < 0.0015) {
          clearInterval(interval);
          return { ...prev, status: 'arrived' };
        }
        return {
          ...prev,
          latitude: prev.latitude + dLat * 0.12,
          longitude: prev.longitude + dLon * 0.12,
          status: 'en_route',
        };
      });
    }, 1200);
    return () => clearInterval(interval);
  }, [activePreAlert?.decision, selectedHospital?.id]);

  const addLog = (msg) => {
    const time = new Date().toLocaleTimeString();
    setAuditLog((prev) => [{ time, msg }, ...prev]);
  };

  const fetchInitial = async () => {
    const [hRes, aRes, lRes, eRes] = await Promise.all([
      fetch('/api/hospitals'),
      fetch('/api/ambulance'),
      fetch('/api/audit-logs'),
      fetch('/api/emergencies'),
    ]);
    setHospitals(await hRes.json());
    setAmbulance(await aRes.json());
    if (lRes.ok) {
      const logs = await lRes.json();
      setAuditLog(
        logs.map((l) => ({
          time: new Date(l.created_at).toLocaleTimeString(),
          msg: l.message,
        }))
      );
    }
    if (eRes.ok) {
      setEmergenciesHistory(await eRes.json());
    }
  };

  useEffect(() => {
    fetchInitial();
  }, []);

  const toggleCap = (cap) => {
    setRequiredCaps((prev) =>
      prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]
    );
  };

  const handleRegisterEmergency = async (e) => {
    if (e) e.preventDefault();
    const res = await fetch('/api/emergencies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        case_summary: caseSummary,
        required_capabilities: requiredCaps,
        require_icu: requireIcu,
        require_ventilator: requireVent,
        ambulance_lat: ambulance?.latitude,
        ambulance_lon: ambulance?.longitude,
      }),
    });
    const data = await res.json();
    setActiveEmergency(data.emergency);
    setEligible(data.eligible);
    setExcluded(data.excluded);
    setSelectedHospital(data.eligible[0] || null);
    setActivePreAlert(null);
    setAiSummary(null);
    addLog(
      `Matched ${data.eligible.length} eligible, ${data.excluded.length} excluded for "${data.emergency.case_summary.slice(0, 40)}..."`
    );
  };

  const handleSendPreAlert = async (hospital) => {
    if (!activeEmergency || !hospital) return;
    setSelectedHospital(hospital);
    const res = await fetch('/api/pre-alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emergency_id: activeEmergency.id,
        hospital_id: hospital.id,
      }),
    });
    const alert = await res.json();
    setActivePreAlert(alert);
    addLog(`Pre-alert sent to ${hospital.shortName} (pending confirmation)`);
  };

  const handlePreAlertDecision = async (decision) => {
    if (!activePreAlert) return;
    const res = await fetch(`/api/pre-alerts/${activePreAlert.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision,
        reason:
          decision === 'accepted'
            ? 'ICU bed & Cardiology team ready'
            : 'Sudden ICU surge — cannot accept',
      }),
    });
    const data = await res.json();
    setActivePreAlert(data.alert);
    setActiveEmergency(data.emergency);

    if (decision === 'accepted') {
      addLog(`CONFIRMED: ${data.alert.hospital_name} accepted pre-alert.`);
    } else {
      addLog(`REJECTED: ${data.alert.hospital_name} rejected (${data.alert.reason}).`);
      if (data.fallbackMatch) {
        setEligible(data.fallbackMatch.eligible);
        setExcluded(data.fallbackMatch.excluded);
        const nextBest = data.fallbackMatch.eligible[0] || null;
        setSelectedHospital(nextBest);
        if (nextBest) {
          addLog(`FALLBACK OFFERED: ${nextBest.shortName} (ETA ${nextBest.eta_mins} min).`);
        } else {
          addLog(`WARNING: No eligible fallback hospitals remain.`);
        }
      }
    }
  };

  const handleSelectMapOrigin = (lat, lon) => {
    setAmbulance((prev) => (prev ? { ...prev, latitude: lat, longitude: lon } : prev));
    setOriginLabel(`Map Pin (${lat}, ${lon})`);
    addLog(`Origin set via map click to (${lat}, ${lon})`);
  };

  const handleCopyHandover = async () => {
    if (!aiSummary) return;
    const text = [
      aiSummary.draft_title,
      `Receiving Hospital: ${aiSummary.receiving_hospital}`,
      `Chief Complaint: ${aiSummary.chief_complaint}`,
      `Required Resources: ${aiSummary.required_resources}`,
      `Notes: ${aiSummary.dispatcher_notes_raw}`,
      `Notice: ${aiSummary.safety_notice}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHandover(true);
      setTimeout(() => setCopiedHandover(false), 2000);
    } catch {
      addLog('Clipboard copy not permitted in this browser context.');
    }
  };

  const handleGenerateAiSummary = async () => {
    const res = await fetch('/api/ai-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notes: caseSummary,
        required_capabilities: requiredCaps,
        hospital_name: selectedHospital?.shortName,
      }),
    });
    setAiSummary(await res.json());
    addLog('Generated AI-assisted handover draft for human review.');
  };

  const handleUpdateReadiness = async (id, patch) => {
    await fetch(`/api/hospitals/${id}/readiness`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await fetchInitial();
    addLog(`Updated readiness for ${id}`);
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      addLog('Geolocation is not supported by this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        setAmbulance((prev) => (prev ? { ...prev, latitude: lat, longitude: lon } : prev));
        setOriginLabel(`GPS (${lat}, ${lon})`);
        setLocating(false);
        addLog(`Updated origin to GPS location (${lat}, ${lon})`);
      },
      (err) => {
        setLocating(false);
        addLog(`Could not get GPS location (${err.message}); keeping Bandra/Khar origin.`);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleReset = async () => {
    await fetch('/api/reset', { method: 'POST' });
    setActiveEmergency(null);
    setEligible([]);
    setExcluded([]);
    setSelectedHospital(null);
    setActivePreAlert(null);
    setAiSummary(null);
    setAuditLog([]);
    setOriginLabel('Bandra/Khar (19.0544, 72.8402)');
    await fetchInitial();
  };

  const runMustHaveDemo = async () => {
    await handleReset();
    setCaseSummary('58M acute chest pain, diaphoresis, BP 90/60, suspected STEMI');
    setRequiredCaps(['Cardiology']);
    setRequireIcu(true);
    setRequireVent(false);
    setTab('dispatcher');
    // Trigger match
    const res = await fetch('/api/emergencies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        case_summary: '58M acute chest pain, diaphoresis, BP 90/60, suspected STEMI',
        required_capabilities: ['Cardiology'],
        require_icu: true,
        require_ventilator: false,
      }),
    });
    const data = await res.json();
    setActiveEmergency(data.emergency);
    setEligible(data.eligible);
    setExcluded(data.excluded);
    setSelectedHospital(data.eligible[0] || null);
    addLog('Demo Scenario: Hospital A (closest) excluded (0 ICU beds, no Cardiology).');
    if (data.eligible[0]) {
      addLog(`Demo Scenario: ${data.eligible[0].shortName} ranked #1. Send Pre-Alert to test fallback!`);
    }
  };

  return (
    <div className="app-shell">
      <div className="safety-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleUseMyLocation}
            disabled={locating}
          >
            <MapPin size={13} /> {locating ? 'Locating...' : 'Use My Location'}
          </button>
          <span style={{ color: '#cbd5e1', fontSize: 13 }}>
            Origin: <strong>{originLabel}</strong>
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary btn-sm" onClick={runMustHaveDemo}>
            <Play size={13} /> Run Must-Have Demo
          </button>
          <button className="btn btn-sm" onClick={handleReset}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      </div>

      <header className="header">
        <div>
          <h1>
            <Ambulance size={24} color="#38bdf8" /> ReadyScore
          </h1>
          <div className="header-sub">
            Readiness-First Ambulance Routing &amp; Hospital Coordination (Mumbai Prototype)
          </div>
        </div>

        <div className="tabs">
          <button
            className={`btn ${tab === 'dispatcher' ? 'btn-primary' : ''}`}
            onClick={() => setTab('dispatcher')}
          >
            <Activity size={15} /> Dispatcher Console
          </button>
          <button
            className={`btn ${tab === 'readiness' ? 'btn-primary' : ''}`}
            onClick={() => setTab('readiness')}
          >
            <Hospital size={15} /> Hospital Readiness Board ({hospitals.length})
          </button>
          <button
            className={`btn ${tab === 'pitch' ? 'btn-primary' : ''}`}
            onClick={() => setTab('pitch')}
          >
            <FileText size={15} /> Demo &amp; Pitch
          </button>
        </div>
      </header>

      {tab === 'dispatcher' ? (
        <div className="grid-main">
          {/* LEFT COLUMN: Emergency Registration + Matcher Results */}
          <div>
            <div className="card">
              <h2>
                <AlertTriangle size={16} color="#f59e0b" /> 1. Register Emergency
              </h2>
              <form onSubmit={handleRegisterEmergency}>
                <div className="form-group">
                  <label>Case Summary / Dispatcher Notes</label>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={caseSummary}
                    onChange={(e) => setCaseSummary(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label>Required Specialist Capabilities (Hard Filter)</label>
                  <div className="chip-row">
                    {SPECIALISTS.map((cap) => (
                      <button
                        type="button"
                        key={cap}
                        className={`chip ${requiredCaps.includes(cap) ? 'active' : ''}`}
                        onClick={() => toggleCap(cap)}
                      >
                        {cap}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-group" style={{ display: 'flex', gap: 16 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#f8fafc' }}>
                    <input
                      type="checkbox"
                      checked={requireIcu}
                      onChange={(e) => setRequireIcu(e.target.checked)}
                    />
                    Require ICU Bed
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#f8fafc' }}>
                    <input
                      type="checkbox"
                      checked={requireVent}
                      onChange={(e) => setRequireVent(e.target.checked)}
                    />
                    Require Ventilator
                  </label>
                </div>

                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                  Find Ready Hospitals
                </button>
              </form>
            </div>

            {activeEmergency && (
              <div className="card">
                <h2>
                  <CheckCircle2 size={16} color="#22c55e" /> 2. Eligible Hospitals ({eligible.length})
                </h2>
                {eligible.length === 0 ? (
                  <p style={{ color: '#f87171', fontSize: 13 }}>
                    No hospitals meet all mandatory requirements. Use manual dispatcher override.
                  </p>
                ) : (
                  eligible.map((h, idx) => (
                    <div
                      key={h.id}
                      className={`hospital-item ${
                        selectedHospital?.id === h.id ? 'selected' : ''
                      }`}
                      onClick={() => setSelectedHospital(h)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="hospital-top">
                        <div>
                          <strong>
                            #{idx + 1} {h.shortName}
                          </strong>
                          <div className="hospital-meta">
                            <span>ETA: {h.eta_mins} min</span>
                            <span>{h.distance_km} km</span>
                            <span>ICU: {h.icu_beds_available}</span>
                            <span>Vent: {h.ventilators_available}</span>
                            <span>Updated {h.readiness_age_mins}m ago</span>
                          </div>
                        </div>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSendPreAlert(h);
                          }}
                        >
                          <Send size={12} /> Pre-Alert
                        </button>
                      </div>
                    </div>
                  ))
                )}

                <h3 style={{ marginTop: 16, color: '#f87171', fontSize: 14 }}>
                  <XCircle size={15} color="#ef4444" /> Excluded by Hard Filters ({excluded.length})
                </h3>
                {excluded.map((h) => (
                  <div key={h.id} className="hospital-item excluded">
                    <div className="hospital-top">
                      <strong>{h.shortName}</strong>
                      <span className="badge badge-red">{h.distance_km} km away</span>
                    </div>
                    <ul className="reason-list">
                      {h.exclusion_reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Map + Pre-Alert Workflow + AI Summary + Audit Log */}
          <div>
            <div className="card">
              <h2>
                <MapPin size={16} color="#38bdf8" /> 3. Live Route &amp; Hospital Map
              </h2>
              <RouteMap
                ambulance={ambulance}
                hospitals={hospitals}
                selectedHospital={selectedHospital}
                onSelectOrigin={handleSelectMapOrigin}
              />
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>
                Tip: Click anywhere on the map to set a custom ambulance/incident origin.
              </div>
            </div>

            {activePreAlert && (
              <div className="card">
                <h2>
                  <Clock size={16} color="#38bdf8" /> 4. Pre-Alert &amp; Fallback Workflow
                </h2>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div>
                    <div>
                      <strong>Target:</strong> {activePreAlert.hospital_name}
                    </div>
                    <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 4 }}>
                      Status:{' '}
                      <span
                        className={`badge ${
                          activePreAlert.decision === 'accepted'
                            ? 'badge-green'
                            : activePreAlert.decision === 'rejected'
                            ? 'badge-red'
                            : 'badge-amber'
                        }`}
                      >
                        {activePreAlert.decision.toUpperCase()}
                      </span>
                      {activePreAlert.reason && ` — ${activePreAlert.reason}`}
                    </div>
                  </div>

                  {activePreAlert.decision === 'pending' && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn btn-success btn-sm"
                        onClick={() => handlePreAlertDecision('accepted')}
                      >
                        <CheckCircle2 size={14} /> Hospital Accepts
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handlePreAlertDecision('rejected')}
                      >
                        <XCircle size={14} /> Hospital Rejects (Trigger Fallback)
                      </button>
                    </div>
                  )}

                  {activePreAlert.decision === 'rejected' && selectedHospital && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSendPreAlert(selectedHospital)}
                    >
                      <Send size={14} /> Send Pre-Alert to Fallback: {selectedHospital.shortName}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0 }}>
                  <FileText size={16} color="#38bdf8" /> 5. AI Handover Summary (Optional Draft)
                </h2>
                <div style={{ display: 'flex', gap: 8 }}>
                  {aiSummary && (
                    <>
                      <button className="btn btn-sm" onClick={handleCopyHandover}>
                        <Copy size={13} /> {copiedHandover ? 'Copied!' : 'Copy'}
                      </button>
                      <button className="btn btn-sm" onClick={() => window.print()}>
                        <Printer size={13} /> Print
                      </button>
                    </>
                  )}
                  <button className="btn btn-sm" onClick={handleGenerateAiSummary}>
                    Generate Draft
                  </button>
                </div>
              </div>
              {aiSummary && (
                <div
                  style={{
                    marginTop: 12,
                    background: '#0f172a',
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid #334155',
                    fontSize: 13,
                  }}
                >
                  <div>
                    <strong>{aiSummary.draft_title}</strong>
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <strong>Receiving:</strong> {aiSummary.receiving_hospital}
                  </div>
                  <div>
                    <strong>Chief Complaint:</strong> {aiSummary.chief_complaint}
                  </div>
                  <div>
                    <strong>Required Resources:</strong> {aiSummary.required_resources}
                  </div>
                  <div style={{ marginTop: 8, color: '#fbbf24', fontSize: 12 }}>
                    {aiSummary.safety_notice}
                  </div>
                </div>
              )}
            </div>

            {auditLog.length > 0 && (
              <div className="card">
                <h3>Decision &amp; Audit Log</h3>
                <div style={{ maxHeight: 140, overflowY: 'auto', fontSize: 12, color: '#cbd5e1' }}>
                  {auditLog.map((entry, i) => (
                    <div key={i} style={{ marginBottom: 4 }}>
                      <span style={{ color: '#64748b' }}>[{entry.time}]</span> {entry.msg}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {emergenciesHistory.length > 0 && (
              <div className="card">
                <h3>
                  <History size={15} color="#38bdf8" /> Recent Incidents ({emergenciesHistory.length})
                </h3>
                <div style={{ maxHeight: 160, overflowY: 'auto', fontSize: 12, color: '#cbd5e1' }}>
                  {emergenciesHistory.slice(0, 8).map((emg) => (
                    <div
                      key={emg.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '6px 0',
                        borderBottom: '1px solid #334155',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {emg.case_summary}
                      </span>
                      <span className="badge badge-blue" style={{ flexShrink: 0 }}>
                        {emg.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'readiness' ? (
        /* HOSPITAL READINESS BOARD */
        <div className="card">
          <h2>
            <Hospital size={18} color="#38bdf8" /> Hospital Readiness Board (Simulated Live CRUD)
          </h2>
          <p style={{ fontSize: 13, color: '#94a3b8', marginTop: 0 }}>
            Hospitals update ICU beds, ventilators, and emergency status. Data older than 30 minutes
            is automatically flagged as <strong>Stale</strong> and excluded from confirmed-eligible
            routing.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Hospital</th>
                  <th>Status</th>
                  <th>ICU Beds</th>
                  <th>Ventilators</th>
                  <th>Waterlogging</th>
                  <th>Specialists</th>
                  <th>Freshness</th>
                </tr>
              </thead>
              <tbody>
                {hospitals.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <strong>{h.shortName}</strong>
                      <div style={{ fontSize: 11, color: '#64748b' }}>source: {h.source_type}</div>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ width: 120 }}
                        value={h.emergency_status}
                        onChange={(e) =>
                          handleUpdateReadiness(h.id, { emergency_status: e.target.value })
                        }
                      >
                        <option value="open">open</option>
                        <option value="diverting">diverting</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        className="input"
                        style={{ width: 70 }}
                        value={h.icu_beds_available}
                        onChange={(e) =>
                          handleUpdateReadiness(h.id, { icu_beds_available: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        className="input"
                        style={{ width: 70 }}
                        value={h.ventilators_available}
                        onChange={(e) =>
                          handleUpdateReadiness(h.id, { ventilators_available: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ width: 110 }}
                        value={h.waterlogging_risk}
                        onChange={(e) =>
                          handleUpdateReadiness(h.id, { waterlogging_risk: e.target.value })
                        }
                      >
                        <option value="low">low</option>
                        <option value="moderate">moderate</option>
                        <option value="high">high</option>
                      </select>
                    </td>
                    <td style={{ fontSize: 12 }}>{h.specialist_tags.join(', ')}</td>
                    <td>
                      <span className={`badge ${h.is_stale ? 'badge-amber' : 'badge-green'}`}>
                        {h.is_stale
                          ? `STALE (${h.readiness_age_mins}m)`
                          : `Fresh (${h.readiness_age_mins}m)`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>ReadyScore — 30-Second Pitch &amp; Architecture</h2>
          <blockquote
            style={{
              background: '#0f172a',
              borderLeft: '4px solid #38bdf8',
              padding: 14,
              borderRadius: 8,
              margin: '0 0 16px 0',
              fontSize: 14,
            }}
          >
            “ReadyScore helps emergency dispatchers choose a hospital that is ready for the
            patient&apos;s needs, not merely the closest one. It checks hospital readiness, ranks
            eligible hospitals using estimated travel time, shares an advance alert, and provides a
            confirmed fallback if the first hospital cannot accept. Our prototype uses transparent
            rules and clearly labelled simulated data, with AI only assisting the handover summary.”
          </blockquote>

          <h3>Decision Workflow</h3>
          <p style={{ color: '#cbd5e1', fontSize: 13 }}>
            <strong>Requirements</strong> → <strong>Hard-Filter Eligible Hospitals</strong> →{' '}
            <strong>ETA &amp; Freshness Ranking</strong> → <strong>Pre-Alert</strong> →{' '}
            <strong>Accept / Reject</strong> → <strong>Confirmed Fallback</strong>
          </p>

          <h3>Safety &amp; Claims Checklist</h3>
          <ul style={{ color: '#94a3b8', fontSize: 13, lineHeight: 1.7 }}>
            <li>Uses clearly labelled simulated hospital and traffic data.</li>
            <li>Never delays ambulance dispatch while waiting for an API or AI response.</li>
            <li>AI only drafts handover summaries for human review — never diagnoses or overrides staff.</li>
            <li>Qualified human dispatcher/clinician remains the final decision-maker.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
