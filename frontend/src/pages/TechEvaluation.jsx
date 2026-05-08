import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, User, Send, ChevronRight, Terminal, Award, AlertCircle, Globe, Plus, Code, Layers, Settings, Brain } from 'lucide-react';
import { Sidebar } from './Dashboard';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

const CATEGORY_CONFIG = {
    code: { icon: '💻', label: 'Code', color: '#6366f1', bg: '#eef2ff', border: '#c7d2fe' },
    implementation: { icon: '🏗', label: 'Implementation', color: '#0891b2', bg: '#ecfeff', border: '#a5f3fc' },
    system: { icon: '⚙', label: 'System', color: '#ea580c', bg: '#fff7ed', border: '#fed7aa' },
    architecture: { icon: '🧠', label: 'Architecture', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' }
};

const TechEvaluation = () => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [messages, setMessages] = useState([
        { role: 'bot', content: "Welcome to the Code-DNA Technical Auditor. Upload your project files or describe your project, and I'll analyze its structural fingerprint to generate targeted, anti-cheat questions across 4 categories: Code, Implementation, System, and Architecture.\n\n💡 **LANGUAGE-AGNOSTIC EVALUATION**: You can answer in ANY format: code snippets, pseudocode, bullet points, arrows (→), or broken English. We score technical accuracy, NOT grammar." }
    ]);
    const [inputValue, setInputValue] = useState('');
    const [evaluationId, setEvaluationId] = useState(null);
    const [step, setStep] = useState('project'); // 'project', 'questions', 'result'
    const [mode, setMode] = useState('description'); // 'description', 'full_project'
    const [selectedFiles, setSelectedFiles] = useState([]);
    const [loading, setLoading] = useState(false);
    const [timeLeft, setTimeLeft] = useState(120);
    const [isTimerActive, setIsTimerActive] = useState(false);
    const [isPrivacyProtected, setIsPrivacyProtected] = useState(false);
    const [codeDNASummary, setCodeDNASummary] = useState(null);
    const [finalReport, setFinalReport] = useState(null);
    const chatEndRef = useRef(null);

    const scrollToBottom = () => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        const handleFocus = () => setIsPrivacyProtected(false);
        const handleBlur = () => setIsPrivacyProtected(true);
        const handleVisibility = () => {
            if (document.hidden) setIsPrivacyProtected(true);
        };

        window.addEventListener('focus', handleFocus);
        window.addEventListener('blur', handleBlur);
        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('blur', handleBlur);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, []);

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    useEffect(() => {
        let timer;
        if (isTimerActive && timeLeft > 0) {
            timer = setInterval(() => {
                setTimeLeft(prev => prev - 1);
            }, 1000);
        } else if (timeLeft === 0 && isTimerActive) {
            handleAutoSubmit();
        }
        return () => clearInterval(timer);
    }, [isTimerActive, timeLeft]);

    const handleAutoSubmit = () => {
        setIsTimerActive(false);
        handleSend("TIME_EXPIRED");
    };

    const handleSend = async (overrideInput = null) => {
        const inputToUse = overrideInput || inputValue;
        if (mode === 'description' && step === 'project' && !inputToUse.trim()) return;
        if (mode === 'full_project' && step === 'project' && selectedFiles.length === 0) return;
        if (step === 'questions' && !inputToUse.trim()) return;
        if (loading) return;

        setIsTimerActive(false);
        const currentInput = inputToUse;
        setInputValue('');

        if (mode === 'full_project' && step === 'project') {
            setMessages(prev => [...prev, { role: 'user', content: `Analyzed codebase comprising ${selectedFiles.length} files.` }]);
        } else {
            setMessages(prev => [...prev, { role: 'user', content: currentInput }]);
        }

        setLoading(true);

        try {
            if (step === 'project') {
                let res;
                if (mode === 'full_project') {
                    const formData = new FormData();
                    selectedFiles.forEach(file => formData.append('files', file));
                    res = await api.post('/evaluate/project', formData, {
                        headers: { 'Content-Type': 'multipart/form-data' }
                    });
                } else {
                    res = await api.post('/evaluate/start', { project_description: currentInput });
                }
                setEvaluationId(res.data.evaluation_id);

                // Store Code-DNA summary if available
                if (res.data.code_dna_summary) {
                    setCodeDNASummary(res.data.code_dna_summary);
                }

                const qCat = res.data.question_category || 'code';
                setMessages(prev => [...prev, {
                    role: 'bot',
                    content: `Code-DNA analysis complete! Here is my first question:\n\n**${res.data.question}**`,
                    questionCategory: qCat
                }]);
                setStep('questions');
                setTimeLeft(res.data.timer || 120);
                setIsTimerActive(true);
            } else if (step === 'questions') {
                const res = await api.post('/evaluate/answer', { evaluation_id: evaluationId, user_answer: currentInput });

                const level = res.data.technical_level || res.data.classification;
                if (level && level !== 'pending') {
                    // Store final report data
                    setFinalReport({
                        overall_score: res.data.overall_score || parseInt(level) || 0,
                        category_scores: res.data.category_scores || {},
                        strong_areas: res.data.strong_areas || [],
                        moderate_areas: res.data.moderate_areas || [],
                        weak_areas: res.data.weak_areas || [],
                        reasoning: res.data.reasoning || ''
                    });

                    setMessages(prev => [...prev, {
                        role: 'bot',
                        content: res.data.reasoning || `Technical Audit Complete! Score: ${level}`,
                        isResult: true,
                        classification: level
                    }]);
                    setStep('result');
                } else if (res.data.questions && res.data.questions.length > 0) {
                    const nextQObj = res.data.questions[res.data.questions.length - 1];
                    const nextQ = nextQObj.question;
                    const nextCat = nextQObj.category || 'code';
                    setMessages(prev => [...prev, {
                        role: 'bot',
                        content: nextQ,
                        questionCategory: nextCat
                    }]);
                    setTimeLeft(nextQObj.timer || 120);
                    setIsTimerActive(true);
                }
            }
        } catch (err) {
            console.error(err);
            const errorMsg = err.response?.data?.message || "Sorry, I encountered an error. Please try again in a moment.";
            setMessages(prev => [...prev, { role: 'bot', content: errorMsg }]);
        } finally {
            setLoading(false);
        }
    };

    const getCategoryBadge = (category) => {
        const config = CATEGORY_CONFIG[category];
        if (!config) return null;
        return (
            <div className="category-badge" style={{ background: config.bg, color: config.color, borderColor: config.border }}>
                <span className="badge-icon">{config.icon}</span>
                <span>{config.label}</span>
            </div>
        );
    };

    const getScoreColor = (score) => {
        if (score >= 75) return '#10b981';
        if (score >= 40) return '#f59e0b';
        return '#ef4444';
    };

    return (
        <div className="dashboard-layout">
            <Sidebar current="evaluation" navigate={navigate} logout={logout} />

            <main className="main-area" style={{ overflowY: 'auto', height: '100vh' }}>
                <div className="main-container" style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
                    <div className="main-header">
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <Bot size={28} color="#6366f1" />
                                <h1>Code-DNA Technical Auditor</h1>
                            </div>
                            <p>Structure-Aware, Anti-Cheat Technical Evaluation</p>
                        </div>
                    </div>

                    {/* Code-DNA Summary Banner */}
                    {codeDNASummary && step !== 'project' && (
                        <div className="dna-summary-banner">
                            <div className="dna-title">🧬 Code-DNA Fingerprint</div>
                            <div className="dna-stats">
                                <div className="dna-stat"><strong>{codeDNASummary.functions_found}</strong> Functions</div>
                                <div className="dna-stat"><strong>{codeDNASummary.routes_found}</strong> Routes</div>
                                <div className="dna-stat"><strong>{codeDNASummary.concepts?.length || 0}</strong> Concepts</div>
                                <div className="dna-stat"><strong>{codeDNASummary.weaknesses_detected}</strong> Weaknesses</div>
                            </div>
                            {codeDNASummary.concepts && codeDNASummary.concepts.length > 0 && (
                                <div className="dna-concepts">
                                    {codeDNASummary.concepts.map((c, i) => (
                                        <span key={i} className="concept-tag">{c.replace(/_/g, ' ')}</span>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className={`chat-container ${isPrivacyProtected ? 'privacy-shield' : ''}`} onContextMenu={(e) => e.preventDefault()}>
                        {isPrivacyProtected && (
                            <div className="privacy-overlay">
                                <AlertCircle size={48} color="#ef4444" />
                                <h2>Technical Audit In Progress</h2>
                                <p>Content is hidden for security. Please return to this tab to continue.</p>
                            </div>
                        )}
                        {step === 'project' && (
                            <div className="mode-selector">
                                <button className={`mode-btn ${mode === 'description' ? 'active' : ''}`} onClick={() => setMode('description')}>
                                    <Terminal size={16} /> <span>Description Mode</span>
                                </button>
                                <button className={`mode-btn ${mode === 'full_project' ? 'active' : ''}`} onClick={() => setMode('full_project')}>
                                    <Globe size={16} /> <span>Full Project Mode</span>
                                </button>
                                <div className="language-badge">
                                    <Layers size={14} /> <span>Technical-First Scoring</span>
                                </div>
                            </div>
                        )}
                        {step !== 'project' && step !== 'result' && (
                            <div className="compact-language-hint">
                                <Award size={14} /> <span>Logic & Code &gt; English Fluency</span>
                            </div>
                        )}
                        <div className="messages-list">
                            {messages.map((msg, i) => (
                                <div key={i} className={`message-wrapper ${msg.role}`}>
                                    <div className="message-icon">
                                        {msg.role === 'bot' ? <Bot size={18} /> : <User size={18} />}
                                    </div>
                                    <div className={`message-bubble ${msg.isResult ? 'result-bubble' : ''}`}>
                                        {msg.questionCategory && msg.role === 'bot' && !msg.isResult && (
                                            getCategoryBadge(msg.questionCategory)
                                        )}
                                        {msg.isResult && (
                                            <div className="result-header">
                                                {msg.classification && parseInt(msg.classification) > 50 ? <Award color="#fbbf24" /> : <AlertCircle color="#6366f1" />}
                                                <span>{msg.classification} — Audit Complete</span>
                                            </div>
                                        )}
                                        <div className="message-text">
                                            {msg.content.split('\n').map((line, j) => (
                                                <p key={j}>{line}</p>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            ))}
                            {loading && (
                                <div className="message-wrapper bot">
                                    <div className="message-icon"><Bot size={18} /></div>
                                    <div className="message-bubble loading-bubble">
                                        <div className="dot-flashing"></div>
                                    </div>
                                </div>
                            )}
                            <div ref={chatEndRef} />
                        </div>

                        {step !== 'result' && (
                            <div className="chat-input-area">
                                {isTimerActive && (
                                    <div className={`timer-container ${timeLeft < 20 ? 'timer-danger' : ''}`}>
                                        <Terminal size={14} />
                                        <span>Response Window: <strong>{timeLeft}s</strong></span>
                                        <div className="timer-bar">
                                            <div className="timer-progress" style={{ width: `${Math.min((timeLeft / 120) * 100, 100)}%` }}></div>
                                        </div>
                                    </div>
                                )}
                                {mode === 'full_project' && step === 'project' ? (
                                    <div className="file-upload-section">
                                        <div className="upload-options">
                                            <div className="upload-option">
                                                <input
                                                    type="file"
                                                    id="file-input"
                                                    multiple
                                                    style={{ display: 'none' }}
                                                    onChange={e => setSelectedFiles(Array.from(e.target.files))}
                                                />
                                                <label htmlFor="file-input" className="file-dropzone mini">
                                                    <Plus size={24} />
                                                    <div className="dropzone-text">
                                                        <strong>Select Files</strong>
                                                    </div>
                                                </label>
                                            </div>
                                            <div className="upload-option">
                                                <input
                                                    type="file"
                                                    id="folder-input"
                                                    webkitdirectory="true"
                                                    directory="true"
                                                    style={{ display: 'none' }}
                                                    onChange={e => setSelectedFiles(Array.from(e.target.files))}
                                                />
                                                <label htmlFor="folder-input" className="file-dropzone mini">
                                                    <Globe size={24} />
                                                    <div className="dropzone-text">
                                                        <strong>Select Folder</strong>
                                                    </div>
                                                </label>
                                            </div>
                                        </div>

                                        {selectedFiles.length > 0 && (
                                            <div className="selected-files-status">
                                                <Award size={16} color="#10b981" />
                                                <span>{selectedFiles.length} files staged for Code-DNA analysis</span>
                                            </div>
                                        )}

                                        <button
                                            className="btn-primary full-width"
                                            onClick={handleSend}
                                            disabled={loading || selectedFiles.length === 0}
                                            style={{ marginTop: '0.5rem', justifyContent: 'center' }}
                                        >
                                            {loading ? '🧬 Extracting Code-DNA...' : '🔬 Begin Code-DNA Audit'}
                                        </button>
                                    </div>
                                ) : (
                                    <div className="chat-input-wrapper">
                                        <textarea
                                            className="chat-input"
                                            placeholder={step === 'project' ? "Describe your project's technology stack (React, Express, SQL, etc.)..." : "Answer here — code, pseudocode, arrows (→), bullet points, or plain English all accepted..."}
                                            value={inputValue}
                                            onChange={e => setInputValue(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter' && !e.shiftKey) {
                                                    e.preventDefault();
                                                    handleSend();
                                                }
                                            }}
                                            rows={step === 'project' ? 4 : 3}
                                        />
                                        <button className="chat-send-btn" onClick={handleSend} disabled={loading || !inputValue.trim()}>
                                            <Send size={20} />
                                        </button>
                                    </div>
                                )}
                                {!(mode === 'full_project' && step === 'project') && (
                                    <div className="chat-hint">
                                        <Terminal size={12} />
                                        <span>{step === 'questions' ? '✅ Code, pseudocode, arrows (→), bullet points, broken English — all scored equally by technical accuracy' : 'Press Enter to submit'}</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* ==================== PROFESSIONAL SCORING DASHBOARD ==================== */}
                        {step === 'result' && finalReport && (
                            <div className="scoring-dashboard">
                                <div className="dashboard-header">
                                    <h2>🔎 Technical Analysis Report</h2>
                                </div>

                                {/* Overall Score */}
                                <div className="overall-score-section">
                                    <div className="overall-circle" style={{ borderColor: getScoreColor(finalReport.overall_score) }}>
                                        <span className="score-number" style={{ color: getScoreColor(finalReport.overall_score) }}>{finalReport.overall_score}%</span>
                                        <span className="score-label">Overall</span>
                                    </div>
                                </div>

                                {/* Category Bars */}
                                <div className="category-scores-grid">
                                    {Object.entries(CATEGORY_CONFIG).map(([key, config]) => {
                                        const score = finalReport.category_scores?.[key] || 0;
                                        return (
                                            <div key={key} className="category-score-item">
                                                <div className="cat-score-header">
                                                    <span className="cat-score-icon">{config.icon}</span>
                                                    <span className="cat-score-label">{config.label}</span>
                                                    <span className="cat-score-value" style={{ color: getScoreColor(score) }}>{score}%</span>
                                                </div>
                                                <div className="cat-score-bar">
                                                    <div className="cat-score-fill" style={{ width: `${score}%`, backgroundColor: getScoreColor(score) }}></div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Strong / Moderate / Weak Areas */}
                                <div className="area-breakdown">
                                    {finalReport.strong_areas?.length > 0 && (
                                        <div className="area-group strong">
                                            <h4>🟢 Strong Areas</h4>
                                            <div className="area-tags">
                                                {finalReport.strong_areas.map((a, i) => <span key={i} className="area-tag green">{a}</span>)}
                                            </div>
                                        </div>
                                    )}
                                    {finalReport.moderate_areas?.length > 0 && (
                                        <div className="area-group moderate">
                                            <h4>🟡 Moderate Areas</h4>
                                            <div className="area-tags">
                                                {finalReport.moderate_areas.map((a, i) => <span key={i} className="area-tag yellow">{a}</span>)}
                                            </div>
                                        </div>
                                    )}
                                    {finalReport.weak_areas?.length > 0 && (
                                        <div className="area-group weak">
                                            <h4>🔴 Weak Areas</h4>
                                            <div className="area-tags">
                                                {finalReport.weak_areas.map((a, i) => <span key={i} className="area-tag red">{a}</span>)}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="dashboard-actions">
                                    <button className="btn-secondary" onClick={() => window.location.reload()}>Start New Evaluation</button>
                                    <button className="btn-primary" onClick={() => navigate('/')}>Return to Dashboard</button>
                                </div>
                            </div>
                        )}

                        {step === 'result' && !finalReport && (
                            <div className="chat-result-actions">
                                <button className="btn-secondary" onClick={() => window.location.reload()}>Start New Evaluation</button>
                                <button className="btn-primary" onClick={() => navigate('/')}>Return to Dashboard</button>
                            </div>
                        )}
                    </div>
                </div>
            </main>

            <style>{`
                .chat-container {
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                    background: #ffffff;
                    border-radius: 1.25rem;
                    border: 1px solid #e2e8f0;
                    box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.05);
                    overflow: visible;
                    margin-top: 1.5rem;
                    min-height: 400px;
                    position: relative;
                }

                @media (max-width: 768px) {
                    .chat-container {
                        max-height: none;
                        height: auto;
                    }
                }

                .mode-selector {
                    display: flex;
                    padding: 1rem;
                    gap: 0.5rem;
                    background: #f8fafc;
                    border-bottom: 1px solid #e2e8f0;
                }

                .mode-btn {
                    flex: 1;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                    padding: 0.75rem;
                    border-radius: 0.75rem;
                    border: 1px solid #e2e8f0;
                    background: white;
                    color: #64748b;
                    font-size: 0.85rem;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .mode-btn.active {
                    background: #6366f1;
                    color: white;
                    border-color: #6366f1;
                    box-shadow: 0 4px 6px -1px rgba(99, 102, 241, 0.2);
                }

                /* ========== DNA SUMMARY BANNER ========== */
                .dna-summary-banner {
                    margin: 1rem 0 0 0;
                    padding: 1rem 1.25rem;
                    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
                    border-radius: 1rem;
                    border: 1px solid #334155;
                }
                .dna-title { color: #94a3b8; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 0.75rem; }
                .dna-stats { display: flex; gap: 1.25rem; margin-bottom: 0.75rem; flex-wrap: wrap; }
                .dna-stat { color: #e2e8f0; font-size: 0.85rem; }
                .dna-stat strong { color: #6366f1; font-size: 1.1rem; margin-right: 0.3rem; }
                .dna-concepts { display: flex; gap: 0.4rem; flex-wrap: wrap; }
                .concept-tag { background: #334155; color: #94a3b8; padding: 0.2rem 0.6rem; border-radius: 1rem; font-size: 0.7rem; font-weight: 600; text-transform: capitalize; }

                .file-upload-section { display: flex; flex-direction: column; gap: 1rem; }
                .upload-options { display: flex; gap: 1rem; margin-bottom: 1rem; }
                .upload-option { flex: 1; }
                .file-dropzone {
                    display: flex; flex-direction: column; align-items: center; justify-content: center;
                    padding: 2.5rem; border: 2px dashed #e2e8f0; border-radius: 1rem; background: #f8fafc;
                    color: #64748b; cursor: pointer; transition: all 0.2s; text-align: center; gap: 1rem;
                }
                .file-dropzone.mini { padding: 1.5rem 1rem; gap: 0.5rem; }
                .file-dropzone:hover { border-color: #6366f1; background: #f1f5f9; color: #475569; }
                .selected-files-status {
                    display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1rem;
                    background: #ecfdf5; border: 1px solid #d1fae5; border-radius: 0.75rem;
                    color: #065f46; font-size: 0.85rem; font-weight: 600; margin-bottom: 1rem;
                }
                .dropzone-text { display: flex; flex-direction: column; gap: 0.25rem; }
                .dropzone-text strong { font-size: 1rem; color: #1e293b; }
                .full-width { width: 100%; }

                .messages-list {
                    flex: 1; padding: 2rem; overflow-y: auto;
                    display: flex; flex-direction: column; gap: 1.5rem; background: #f8fafc;
                }

                .message-wrapper { display: flex; gap: 1rem; max-width: 85%; }
                .message-wrapper.user { align-self: flex-end; flex-direction: row-reverse; }

                .message-icon {
                    width: 36px; height: 36px; border-radius: 10px;
                    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
                }
                .bot .message-icon { background: #6366f1; color: white; }
                .user .message-icon { background: #1e293b; color: white; }

                .message-bubble {
                    padding: 1rem 1.25rem; border-radius: 1rem; font-size: 0.95rem;
                    line-height: 1.5; box-shadow: 0 1px 2px rgba(0,0,0,0.05);
                }
                .bot .message-bubble { background: white; color: #334155; border: 1px solid #e2e8f0; border-top-left-radius: 0; }
                .user .message-bubble { background: #6366f1; color: white; border-top-right-radius: 0; }
                .bot .message-bubble { user-select: none; }

                /* ========== CATEGORY BADGES ========== */
                .category-badge {
                    display: inline-flex; align-items: center; gap: 0.4rem;
                    padding: 0.3rem 0.75rem; border-radius: 2rem; font-size: 0.72rem;
                    font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase;
                    margin-bottom: 0.75rem; width: fit-content; border: 1px solid;
                }
                .badge-icon { font-size: 0.85rem; }

                .badge-icon { font-size: 0.85rem; }

                .timer-container {
                    display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1rem;
                    padding: 0.5rem 1rem; background: #f8fafc; border-radius: 0.5rem;
                    border: 1px solid #e2e8f0; font-size: 0.85rem; color: #475569;
                }
                .timer-danger { color: #ef4444; border-color: #fee2e2; background: #fef2f2; }
                .timer-bar { flex: 1; height: 4px; background: #e2e8f0; border-radius: 2px; overflow: hidden; }
                .timer-progress { height: 100%; background: #6366f1; transition: width 1s linear; }
                .timer-danger .timer-progress { background: #ef4444; }

                .privacy-shield { filter: blur(20px) !important; pointer-events: none; }
                .privacy-overlay {
                    position: absolute; inset: 0; background: white; z-index: 1000;
                    display: flex; flex-direction: column; align-items: center; justify-content: center;
                    gap: 1rem; text-align: center; padding: 2rem;
                }
                .privacy-overlay h2 { color: #1e293b; margin: 0; }
                .privacy-overlay p { color: #64748b; }

                @media print { body { display: none !important; } }

                .result-bubble { border: 2px solid #fbbf24 !important; background: #fffbeb !important; }
                .result-header {
                    display: flex; align-items: center; gap: 0.5rem; font-weight: 700;
                    color: #92400e; margin-bottom: 0.75rem; padding-bottom: 0.75rem;
                    border-bottom: 1px solid #fde68a;
                }

                .message-text p { margin-bottom: 0.5rem; }
                .message-text p:last-child { margin-bottom: 0; }

                .chat-input-area { padding: 1.5rem 2rem; background: white; border-top: 1px solid #e2e8f0; }
                .chat-input-wrapper {
                    display: flex; align-items: center; background: #f1f5f9; border-radius: 0.75rem;
                    padding: 0.5rem 1rem; gap: 0.5rem; border: 1px solid transparent; transition: all 0.2s;
                }
                .chat-input-wrapper:focus-within { background: white; border-color: #6366f1; box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.1); }
                .chat-input {
                    flex: 1; background: transparent; border: none; outline: none; padding: 0.5rem 0;
                    font-size: 0.95rem; resize: none; font-family: inherit; color: #1e293b;
                    max-height: 150px; overflow-y: auto;
                }
                .chat-send-btn {
                    background: #6366f1; color: white; border: none; width: 36px; height: 36px;
                    border-radius: 8px; display: flex; align-items: center; justify-content: center;
                    cursor: pointer; transition: all 0.2s;
                }
                .chat-send-btn:hover { background: #4f46e5; transform: scale(1.05); }
                .chat-send-btn:disabled { background: #cbd5e1; cursor: not-allowed; transform: none; }
                .chat-hint {
                    display: flex; align-items: center; gap: 0.35rem; font-size: 0.75rem;
                    color: #94a3b8; margin-top: 0.5rem; margin-left: 0.5rem;
                }
                .language-badge {
                    margin-left: auto; display: flex; align-items: center; gap: 0.4rem;
                    padding: 0.4rem 0.75rem; background: #ecfdf5; color: #059669;
                    border-radius: 2rem; font-size: 0.7rem; font-weight: 700; border: 1px solid #d1fae5;
                }
                .compact-language-hint {
                    display: flex; align-items: center; justify-content: center; gap: 0.5rem;
                    padding: 0.5rem; background: #f0f9ff; color: #0369a1; border-bottom: 1px solid #e0f2fe;
                    font-size: 0.75rem; font-weight: 600;
                }
                .chat-result-actions {
                    padding: 2rem; display: flex; justify-content: center; gap: 1rem;
                    background: #f8fafc; border-top: 1px solid #e2e8f0;
                }

                .loading-bubble { display: flex; align-items: center; min-height: 48px; }
                .dot-flashing {
                    position: relative; width: 8px; height: 8px; border-radius: 5px;
                    background-color: #6366f1; color: #6366f1;
                    animation: dot-flashing 1s infinite linear alternate; animation-delay: 0.5s;
                }
                .dot-flashing::before, .dot-flashing::after {
                    content: ""; display: inline-block; position: absolute; top: 0;
                }
                .dot-flashing::before {
                    left: -15px; width: 8px; height: 8px; border-radius: 5px;
                    background-color: #6366f1; animation: dot-flashing 1s infinite linear alternate; animation-delay: 0s;
                }
                .dot-flashing::after {
                    left: 15px; width: 8px; height: 8px; border-radius: 5px;
                    background-color: #6366f1; animation: dot-flashing 1s infinite linear alternate; animation-delay: 1s;
                }
                @keyframes dot-flashing {
                    0% { background-color: #6366f1; }
                    50%, 100% { background-color: rgba(99, 102, 241, 0.2); }
                }

                /* ==================== SCORING DASHBOARD ==================== */
                .scoring-dashboard {
                    padding: 2rem;
                    background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
                    border-top: 1px solid #e2e8f0;
                    overflow-y: visible;
                }
                .dashboard-header {
                    text-align: center;
                    margin-bottom: 2rem;
                }
                .dashboard-header h2 {
                    color: #0f172a;
                    font-size: 1.5rem;
                    font-weight: 800;
                    margin: 0;
                }

                /* Overall Score Circle */
                .overall-score-section {
                    display: flex;
                    justify-content: center;
                    margin-bottom: 2rem;
                }
                .overall-circle {
                    width: 130px;
                    height: 130px;
                    border-radius: 50%;
                    border: 6px solid;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    background: white;
                    box-shadow: 0 8px 25px rgba(0,0,0,0.08);
                }
                .score-number {
                    font-size: 2.5rem;
                    font-weight: 900;
                    line-height: 1;
                }
                .score-label {
                    font-size: 0.75rem;
                    color: #64748b;
                    font-weight: 600;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                    margin-top: 0.25rem;
                }

                /* Category Score Bars */
                .category-scores-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 1rem;
                    margin-bottom: 2rem;
                }
                .category-score-item {
                    background: white;
                    padding: 1rem 1.25rem;
                    border-radius: 1rem;
                    border: 1px solid #e2e8f0;
                    box-shadow: 0 2px 4px rgba(0,0,0,0.03);
                }
                .cat-score-header {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    margin-bottom: 0.75rem;
                }
                .cat-score-icon { font-size: 1.2rem; }
                .cat-score-label { flex: 1; font-size: 0.85rem; font-weight: 700; color: #334155; }
                .cat-score-value { font-size: 1.1rem; font-weight: 800; }
                .cat-score-bar {
                    height: 8px;
                    background: #f1f5f9;
                    border-radius: 4px;
                    overflow: hidden;
                }
                .cat-score-fill {
                    height: 100%;
                    border-radius: 4px;
                    transition: width 1s ease;
                }

                /* Area Breakdown */
                .area-breakdown {
                    display: flex;
                    flex-direction: column;
                    gap: 1rem;
                    margin-bottom: 2rem;
                }
                .area-group h4 {
                    font-size: 0.9rem;
                    font-weight: 700;
                    color: #334155;
                    margin: 0 0 0.5rem 0;
                }
                .area-tags {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 0.4rem;
                }
                .area-tag {
                    padding: 0.35rem 0.85rem;
                    border-radius: 2rem;
                    font-size: 0.78rem;
                    font-weight: 600;
                }
                .area-tag.green { background: #ecfdf5; color: #065f46; border: 1px solid #d1fae5; }
                .area-tag.yellow { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
                .area-tag.red { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }

                /* Dashboard Actions */
                .dashboard-actions {
                    display: flex;
                    justify-content: center;
                    gap: 1rem;
                }
            `}</style>
        </div>
    );
};

export default TechEvaluation;
