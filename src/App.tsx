import React, { useState, useEffect, useRef } from 'react';
import { useDropzone } from 'react-dropzone';
import { 
  Upload, 
  User, 
  FileText, 
  ArrowRight, 
  Copy, 
  Check, 
  Trash2, 
  Plus,
  X,
  ExternalLink,
  ShieldCheck,
  Zap,
  ChevronRight,
  Edit3,
  Merge,
  ArrowLeft,
  CheckCircle2,
  Circle,
  Calendar,
  ListTodo,
  Ghost,
  Bell
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { parseTaxDocument } from './services/geminiService';
import { TaxData, TransactionLog, Task } from './types';
import { useAuth, AuthButton } from './components/Auth';
import { supabase } from './lib/supabase';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const AppLogo = ({ size = 20, className = "" }: { size?: number, className?: string }) => (
  <div className={cn("inline-flex items-center justify-center overflow-hidden", className)} style={{ width: size, height: size }}>
    <img 
      src="/logo.png" 
      alt="Logo" 
      className="w-full h-full object-contain" 
      referrerPolicy="no-referrer" 
      onError={(e) => { e.currentTarget.src = 'https://picsum.photos/seed/taxlogo/100/100'; }} 
    />
  </div>
);

const VALIDATORS = {
  ssn: (val: string) => /^\d{3}-\d{2}-\d{4}$/.test(val),
  ein: (val: string) => /^\d{2}-\d{7}$/.test(val),
  zip: (val: string) => /^\d{5}(-\d{4})?$/.test(val),
  dob: (val: string) => /^\d{2}\/\d{2}\/\d{4}$/.test(val) || /^\d{4}-\d{2}-\d{2}$/.test(val),
};

interface Client {
  id: string;
  name: string;
  email: string;
  data: TaxData;
  created_at: string;
  driveFileId?: string;
}

export default function App() {
  const { user, loading: authLoading, login, loginGuest } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isQuickUploading, setIsQuickUploading] = useState(false);
  const quickUploadInputRef = useRef<HTMLInputElement>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [view, setView] = useState<'dashboard' | 'assistant'>('dashboard');
  const [logs, setLogs] = useState<TransactionLog[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [isShowingNotifications, setIsShowingNotifications] = useState(false);
  const [isEditingCreds, setIsEditingCreds] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [newTask, setNewTask] = useState({ title: '', description: '', due_date: '' });
  const [editData, setEditData] = useState<TaxData | null>(null);
  const [newCred, setNewCred] = useState({ site: '', username: '', password: '', notes: '' });
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [guidedFieldIndex, setGuidedFieldIndex] = useState<number>(-1);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [pendingMergeSource, setPendingMergeSource] = useState<any>(null);
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [manualClient, setManualClient] = useState({ firstName: '', lastName: '', ssn: '' });
  const [googleTokens, setGoogleTokens] = useState<any>(null);
  const [notifications, setNotifications] = useState<Array<{ id: string, type: 'error' | 'success' | 'info', message: string }>>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [formTypeFilter, setFormTypeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'date' | 'name'>('name');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('guest') === 'true' && !user && !authLoading) {
      loginGuest();
    }
  }, [user, authLoading, loginGuest]);

  const addNotification = (message: string, type: 'error' | 'success' | 'info' = 'info') => {
    const id = Math.random().toString(36).substr(2, 9);
    setNotifications(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 5000);
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'GOOGLE_AUTH_SUCCESS') {
        setGoogleTokens(event.data.tokens);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const apiFetch = async (url: string, options: RequestInit = {}) => {
    let token = null;
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      token = session.access_token;
    }
    
    const headers = {
      ...options.headers,
      'Authorization': token ? `Bearer ${token}` : '',
      'Content-Type': 'application/json',
    };
    return fetch(url, { ...options, headers });
  };

  useEffect(() => {
    if (user) {
      fetchClients();
      fetchUserTasks();
    }
  }, [user]);

  const connectGoogleDrive = async () => {
    try {
      const res = await apiFetch('/api/auth/google/url');
      const { url } = await res.json();
      window.open(url, 'google_auth', 'width=600,height=600');
    } catch (err) {
      console.error("Failed to get auth URL", err);
    }
  };

  const getLogIcon = (action: string) => {
    switch (action) {
      case 'Profile Created': return <AppLogo size={12} />;
      case 'Profile Auto-Merged': return <Merge size={12} className="text-yellow-500" />;
      case 'Manual Edit': return <Edit3 size={12} className="text-blue-500" />;
      case 'Credential Added': return <AppLogo size={12} />;
      default: return <FileText size={12} className="text-gray-500" />;
    }
  };

  const GUIDED_FIELDS = selectedClient ? [
    { label: 'First Name', value: selectedClient.data.personalInfo?.firstName, id: 'fname' },
    { label: 'Last Name', value: selectedClient.data.personalInfo?.lastName, id: 'lname' },
    { label: 'SSN', value: selectedClient.data.personalInfo?.ssn, id: 'ssn' },
    { label: 'Date of Birth', value: selectedClient.data.personalInfo?.dob, id: 'dob' },
    { label: 'Address', value: selectedClient.data.personalInfo?.address, id: 'addr' },
    { label: 'City', value: selectedClient.data.personalInfo?.city, id: 'city' },
    { label: 'State', value: selectedClient.data.personalInfo?.state, id: 'state' },
    { label: 'ZIP', value: selectedClient.data.personalInfo?.zip, id: 'zip' },
    ...(selectedClient.data.income?.w2 || []).flatMap((w2, idx) => [
      { label: `W-2 [${idx+1}] Employer Name`, value: w2.employerName, id: `w2-name-${idx}` },
      { label: `W-2 [${idx+1}] Employer EIN`, value: w2.employerEin, id: `w2-ein-${idx}` },
      { label: `W-2 [${idx+1}] Wages (Box 1)`, value: w2.wages, id: `w2-wages-${idx}` },
      { label: `W-2 [${idx+1}] Fed Tax (Box 2)`, value: w2.fedTaxWithheld, id: `w2-fed-${idx}` },
      { label: `W-2 [${idx+1}] State Tax (Box 17)`, value: w2.stateTaxWithheld, id: `w2-state-${idx}` },
    ]),
    ...(selectedClient.data.healthInsurance1095A || []).flatMap((form, idx) => [
      { label: `1095-A [${idx+1}] Marketplace ID`, value: form.marketplaceId, id: `1095a-mid-${idx}` },
      { label: `1095-A [${idx+1}] Policy Number`, value: form.policyNumber, id: `1095a-pn-${idx}` },
      { label: `1095-A [${idx+1}] Issuer Name`, value: form.issuerName, id: `1095a-in-${idx}` },
      { label: `1095-A [${idx+1}] Recipient Name`, value: form.recipientName, id: `1095a-rn-${idx}` },
      { label: `1095-A [${idx+1}] Recipient SSN`, value: form.recipientSsn, id: `1095a-rssn-${idx}` },
      { label: `1095-A [${idx+1}] Recipient DOB`, value: form.recipientDob, id: `1095a-rdob-${idx}` },
      { label: `1095-A [${idx+1}] Spouse Name`, value: form.spouseName, id: `1095a-sn-${idx}` },
      { label: `1095-A [${idx+1}] Spouse SSN`, value: form.spouseSsn, id: `1095a-sssn-${idx}` },
      { label: `1095-A [${idx+1}] Spouse DOB`, value: form.spouseDob, id: `1095a-sdob-${idx}` },
      { label: `1095-A [${idx+1}] Start Date`, value: form.policyStartDate, id: `1095a-sd-${idx}` },
      { label: `1095-A [${idx+1}] End Date`, value: form.policyTerminationDate, id: `1095a-ed-${idx}` },
      { label: `1095-A [${idx+1}] Address`, value: form.recipientAddress?.addressLine, id: `1095a-addr-${idx}` },
      { label: `1095-A [${idx+1}] City`, value: form.recipientAddress?.city, id: `1095a-city-${idx}` },
      { label: `1095-A [${idx+1}] State`, value: form.recipientAddress?.state, id: `1095a-st-${idx}` },
      { label: `1095-A [${idx+1}] ZIP`, value: form.recipientAddress?.zip, id: `1095a-zip-${idx}` },
      ...(form.coveredIndividuals || []).flatMap((person, pIdx) => [
        { label: `1095-A [${idx+1}] Individual [${pIdx+1}] Name`, value: person.name, id: `1095a-${idx}-p-${pIdx}-n` },
        { label: `1095-A [${idx+1}] Individual [${pIdx+1}] SSN`, value: person.ssn, id: `1095a-${idx}-p-${pIdx}-s` },
        { label: `1095-A [${idx+1}] Individual [${pIdx+1}] DOB`, value: person.dob, id: `1095a-${idx}-p-${pIdx}-d` },
        { label: `1095-A [${idx+1}] Individual [${pIdx+1}] Start`, value: person.coverageStartDate, id: `1095a-${idx}-p-${pIdx}-st` },
        { label: `1095-A [${idx+1}] Individual [${pIdx+1}] End`, value: person.coverageTerminationDate, id: `1095a-${idx}-p-${pIdx}-ed` },
      ]),
      ...(form.monthlyData || []).flatMap(m => [
        { label: `1095-A [${idx+1}] ${m.month} Premium`, value: m.enrollmentPremiums, id: `1095a-${idx}-${m.month}-p` },
        { label: `1095-A [${idx+1}] ${m.month} SLCSP`, value: m.slcspPremium, id: `1095a-${idx}-${m.month}-s` },
        { label: `1095-A [${idx+1}] ${m.month} Advance`, value: m.advancePayment, id: `1095a-${idx}-${m.month}-a` },
      ])
    ])
  ] : [];

  const generateBookmarklet = () => {
    if (!selectedClient) return '';
    const data = JSON.stringify(selectedClient.data);
    const script = `(function(){
      const data = ${data};
      const mappings = {
        'firstName': data.personalInfo?.firstName,
        'lastName': data.personalInfo?.lastName,
        'ssn': data.personalInfo?.ssn,
        'dob': data.personalInfo?.dob,
        'address': data.personalInfo?.address,
        'city': data.personalInfo?.city,
        'state': data.personalInfo?.state,
        'zip': data.personalInfo?.zip,
        ...(data.income?.w2 || []).reduce((acc, w2, idx) => {
          acc[\`w2_name_\${idx}\`] = w2.employerName;
          acc[\`w2_ein_\${idx}\`] = w2.employerEin;
          acc[\`w2_wages_\${idx}\`] = w2.wages;
          acc[\`w2_fed_\${idx}\`] = w2.fedTaxWithheld;
          acc[\`w2_state_\${idx}\`] = w2.stateTaxWithheld;
          return acc;
        }, {}),
        ...(data.healthInsurance1095A || []).reduce((acc, form, idx) => {
          acc[\`1095a_mid_\${idx}\`] = form.marketplaceId;
          acc[\`1095a_pn_\${idx}\`] = form.policyNumber;
          acc[\`1095a_in_\${idx}\`] = form.issuerName;
          acc[\`1095a_rn_\${idx}\`] = form.recipientName;
          acc[\`1095a_rssn_\${idx}\`] = form.recipientSsn;
          acc[\`1095a_rdob_\${idx}\`] = form.recipientDob;
          acc[\`1095a_sn_\${idx}\`] = form.spouseName;
          acc[\`1095a_sssn_\${idx}\`] = form.spouseSsn;
          acc[\`1095a_sdob_\${idx}\`] = form.spouseDob;
          acc[\`1095a_sd_\${idx}\`] = form.policyStartDate;
          acc[\`1095a_ed_\${idx}\`] = form.policyTerminationDate;
          acc[\`1095a_addr_\${idx}\`] = form.recipientAddress?.addressLine;
          acc[\`1095a_city_\${idx}\`] = form.recipientAddress?.city;
          acc[\`1095a_st_\${idx}\`] = form.recipientAddress?.state;
          acc[\`1095a_zip_\${idx}\`] = form.recipientAddress?.zip;
          (form.coveredIndividuals || []).forEach((person, pIdx) => {
            acc[\`1095a_\${idx}_p_\${pIdx}_n\`] = person.name;
            acc[\`1095a_\${idx}_p_\${pIdx}_s\`] = person.ssn;
            acc[\`1095a_\${idx}_p_\${pIdx}_d\`] = person.dob;
          });
          (form.monthlyData || []).forEach(m => {
            acc[\`1095a_\${idx}_\${m.month}_p\`] = m.enrollmentPremiums;
            acc[\`1095a_\${idx}_\${m.month}_s\`] = m.slcspPremium;
            acc[\`1095a_\${idx}_\${m.month}_a\`] = m.advancePayment;
          });
          return acc;
        }, {})
      };
      for(const [id, val] of Object.entries(mappings)){
        const el = document.querySelector(\`input[name*="\${id}" i], input[id*="\${id}" i]\`);
        if(el) {
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      alert('TaxFill AI: Data populated where possible!');
    })()`;
    return `javascript:${encodeURIComponent(script)}`;
  };

  useEffect(() => {
    fetchClients();
  }, []);

  useEffect(() => {
    if (selectedClient) {
      fetchLogs(selectedClient.id);
      fetchTasks(selectedClient.id);
    }
  }, [selectedClient]);

  const fetchClients = async () => {
    if (!user) return;
    try {
      const res = await apiFetch('/api/clients');
      if (!res.ok) throw new Error('Failed to fetch clients');
      const data = await res.json();
      setClients(data);
      if (selectedClient) {
        const updated = data.find((c: Client) => c.id === selectedClient.id);
        if (updated) setSelectedClient(updated);
      }
    } catch (err) {
      console.error("Failed to fetch clients", err);
      addNotification("Failed to fetch clients", "error");
    }
  };

  const fetchLogs = async (clientId: string) => {
    try {
      const res = await apiFetch(`/api/clients/${clientId}/logs`);
      const data = await res.json();
      setLogs(data);
    } catch (err) {
      console.error("Failed to fetch logs", err);
    }
  };

  const fetchTasks = async (clientId: string) => {
    try {
      const res = await apiFetch(`/api/clients/${clientId}/tasks`);
      const data = await res.json();
      setTasks(data);
      fetchUserTasks();
    } catch (err) {
      console.error("Failed to fetch tasks", err);
    }
  };

  const fetchUserTasks = async () => {
    try {
      const res = await apiFetch('/api/tasks');
      const data = await res.json();
      setAllTasks(data);
    } catch (err) {
      console.error("Failed to fetch all tasks", err);
    }
  };

  const saveTask = async () => {
    if (!selectedClient || !newTask.title.trim()) return;
    try {
      const url = editingTask 
        ? `/api/tasks/${editingTask.id}` 
        : `/api/clients/${selectedClient.id}/tasks`;
      
      const method = editingTask ? 'PATCH' : 'POST';

      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(newTask),
      });
      if (res.ok) {
        setNewTask({ title: '', description: '', due_date: '' });
        setIsAddingTask(false);
        setEditingTask(null);
        fetchTasks(selectedClient.id);
        addNotification(editingTask ? "Task updated" : "Task created", "success");
      } else {
        addNotification("Failed to save task", "error");
      }
    } catch (err) {
      console.error("Failed to save task", err);
      addNotification("Error saving task", "error");
    }
  };

  const startEditingTask = (task: Task) => {
    setEditingTask(task);
    setNewTask({
      title: task.title,
      description: task.description || '',
      due_date: task.due_date ? new Date(task.due_date).toISOString().split('T')[0] : ''
    });
    setIsAddingTask(true);
  };

  const toggleTask = async (task: Task) => {
    try {
      const res = await apiFetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: !task.completed }),
      });
      if (res.ok && selectedClient) {
        fetchTasks(selectedClient.id);
      } else {
        addNotification("Failed to update task", "error");
      }
    } catch (err) {
      console.error("Failed to toggle task", err);
      addNotification("Error updating task", "error");
    }
  };

  const deleteTask = async (taskId: number) => {
    if (!confirm("Delete this task?")) return;
    try {
      const res = await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      if (res.ok && selectedClient) {
        fetchTasks(selectedClient.id);
        addNotification("Task deleted", "success");
      } else {
        addNotification("Failed to delete task", "error");
      }
    } catch (err) {
      console.error("Failed to delete task", err);
      addNotification("Error deleting task", "error");
    }
  };

  const onDrop = async (acceptedFiles: File[]) => {
    if (!user) return;
    setIsUploading(true);
    let successCount = 0;
    let failCount = 0;

    try {
      for (const file of acceptedFiles) {
        try {
          const taxData = await parseTaxDocument(file);
          
          // Identify form type
          const type = taxData.income.w2.length > 0 ? 'W-2' : 
                       taxData.income.interest1099INT.length > 0 ? '1099-INT' :
                       taxData.healthInsurance1095A.length > 0 ? '1095-A' : 'Unknown';
          
          taxData.files = [{
            id: Math.random().toString(36).substr(2, 9),
            name: file.name,
            type,
            timestamp: new Date().toISOString()
          }];

          const clientId = Math.random().toString(36).substr(2, 9);
          await apiFetch('/api/clients', {
            method: 'POST',
            body: JSON.stringify({
              id: clientId,
              name: file.name,
              data: taxData
            })
          });
          addNotification(`Successfully processed ${file.name}`, 'success');
          successCount++;
        } catch (err) {
          console.error(`Failed to process ${file.name}:`, err);
          addNotification(`Failed to process ${file.name}: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
          failCount++;
        }
      }
      await fetchClients();
    } catch (err) {
      console.error("Upload process encountered a critical error", err);
      addNotification("A critical error occurred during the upload process.", "error");
    } finally {
      setIsUploading(false);
    }
  };

  const handleQuickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedClient || !user) return;
    
    setIsQuickUploading(true);
    try {
      for (const file of Array.from(files)) {
        const taxData = await parseTaxDocument(file);
        
        // Identify form type
        const type = taxData.income.w2.length > 0 ? 'W-2' : 
                     taxData.income.interest1099INT.length > 0 ? '1099-INT' :
                     taxData.healthInsurance1095A.length > 0 ? '1095-A' : 'Unknown';
        
        taxData.files = [{
          id: Math.random().toString(36).substr(2, 9),
          name: file.name,
          type,
          timestamp: new Date().toISOString()
        }];

        // For quick upload, we'll use POST to trigger the merge logic on the server
        await apiFetch(`/api/clients`, {
          method: 'POST',
          body: JSON.stringify({
            id: selectedClient.id,
            name: selectedClient.name,
            data: taxData,
            action: 'Document Merged'
          })
        });
        addNotification(`Successfully merged ${file.name} into ${selectedClient.name}`, 'success');
      }
      await fetchClients();
    } catch (err) {
      console.error("Quick upload failed:", err);
      addNotification(`Failed to process document: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    } finally {
      setIsQuickUploading(false);
      if (quickUploadInputRef.current) quickUploadInputRef.current.value = '';
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'image/*': ['.png', '.jpg', '.jpeg'],
      'text/plain': ['.txt']
    }
  });

  const deleteClient = async (id: string) => {
    if (!confirm("Are you sure you want to delete this profile?")) return;
    try {
      const res = await apiFetch(`/api/clients/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete profile');
      if (selectedClient?.id === id) setSelectedClient(null);
      await fetchClients();
      addNotification("Profile deleted", "success");
    } catch (err) {
      console.error("Delete client failed", err);
      addNotification("Error deleting profile", "error");
    }
  };

  const copyToClipboard = (text: string, fieldId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const CopyButton = ({ text, fieldId, isValid = true }: { text: string | number | undefined, fieldId: string, isValid?: boolean }) => {
    const val = text?.toString() || '';
    if (!val) return null;
    return (
      <div className="flex items-center gap-2">
        {!isValid && (
          <span className="text-[10px] text-red-500 font-bold bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20">
            INVALID FORMAT
          </span>
        )}
        <button
          onClick={() => copyToClipboard(val, fieldId)}
          className="p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-yellow-500"
          title="Copy to clipboard"
        >
          {copiedField === fieldId ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
        </button>
      </div>
    );
  };

  const FieldRow = ({ label, value, id, type, onEdit }: { label: string, value: any, id: string, type?: keyof typeof VALIDATORS, onEdit?: (val: any) => void }) => {
    const isValid = type && value ? VALIDATORS[type](value.toString()) : true;
    
    let validationMessage = "";
    if (type && value && !isValid) {
      switch (type) {
        case 'ssn': validationMessage = "Must be XXX-XX-XXXX"; break;
        case 'ein': validationMessage = "Must be XX-XXXXXXX"; break;
        case 'zip': validationMessage = "Must be 5 or 9 digits"; break;
        case 'dob': validationMessage = "Must be MM/DD/YYYY or YYYY-MM-DD"; break;
      }
    }

    return (
      <div className="flex items-center justify-between py-2 border-b border-white/5 last:border-0 group">
        <div className="flex flex-col flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">{label}</span>
            {!isValid && (
              <span className="text-[9px] text-red-400 font-bold bg-red-400/10 px-1.5 py-0.5 rounded border border-red-400/20">
                {validationMessage || "INVALID FORMAT"}
              </span>
            )}
            {!value && (
              <span className="text-[9px] text-yellow-500/70 font-bold bg-yellow-500/5 px-1.5 py-0.5 rounded border border-yellow-500/10 italic">
                MISSING
              </span>
            )}
          </div>
          {onEdit ? (
            <input 
              type="text"
              value={value || ''}
              onChange={(e) => onEdit(e.target.value)}
              placeholder={label}
              aria-label={label}
              title={label}
              className="bg-transparent text-sm font-medium text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
            />
          ) : (
            <span className={cn(
              "text-sm font-medium",
              isValid ? (value ? "text-gray-200" : "text-gray-600") : "text-red-400"
            )}>
              {value || '—'}
            </span>
          )}
        </div>
        {!onEdit && <CopyButton text={value} fieldId={id} isValid={isValid} />}
      </div>
    );
  };

  const saveProfile = async () => {
    if (!selectedClient || !editData) return;
    try {
      const name = `${editData.personalInfo?.firstName || ''} ${editData.personalInfo?.lastName || ''}`.trim() || 'Unnamed Client';
      const res = await apiFetch(`/api/clients/${selectedClient.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          data: editData,
          action: 'Manual Edit'
        })
      });
      if (!res.ok) throw new Error('Failed to update profile');
      setIsEditingProfile(false);
      await fetchClients();
      addNotification("Profile updated", "success");
    } catch (err) {
      console.error("Failed to save profile", err);
      addNotification("Failed to update profile", "error");
    }
  };

  const handleManualMerge = async (sourceId: string) => {
    if (!selectedClient) return;
    const source = clients.find(c => c.id === sourceId);
    if (!source) return;
    
    setPendingMergeSource(source);
    setShowMergeModal(true);
  };

  const executeMerge = async () => {
    if (!selectedClient || !pendingMergeSource) return;
    
    try {
      const res = await apiFetch('/api/clients/merge', {
        method: 'POST',
        body: JSON.stringify({
          sourceId: pendingMergeSource.id,
          targetId: selectedClient.id
        }),
      });
      if (res.ok) {
        setShowMergeModal(false);
        setPendingMergeSource(null);
        setMergeSourceId(null);
        await fetchClients();
        addNotification("Profiles merged successfully", "success");
      } else {
        addNotification("Failed to merge profiles", "error");
      }
    } catch (err) {
      console.error("Failed to merge profiles", err);
      addNotification("Error merging profiles", "error");
    }
  };

  const addCredential = async () => {
    if (!selectedClient || !newCred.site || !newCred.username || !user) return;
    
    const updatedData = {
      ...selectedClient.data,
      credentials: [...(selectedClient.data.credentials || []), newCred]
    };

    try {
      const res = await apiFetch(`/api/clients/${selectedClient.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: selectedClient.name,
          data: updatedData,
          action: 'Credential Added'
        })
      });
      if (!res.ok) throw new Error('Failed to add credential');
      setNewCred({ site: '', username: '', password: '', notes: '' });
      setIsEditingCreds(false);
      await fetchClients();
      addNotification("Credential added", "success");
    } catch (err) {
      console.error("Failed to add credential", err);
      addNotification("Error adding credential", "error");
    }
  };

  const addManualClient = async () => {
    if (!manualClient.firstName || !manualClient.lastName || !user) return;

    const taxData: TaxData = {
      personalInfo: {
        firstName: manualClient.firstName,
        lastName: manualClient.lastName,
        ssn: manualClient.ssn,
        dob: '',
        occupation: '',
        address: '',
        city: '',
        state: '',
        zip: ''
      },
      income: { w2: [], interest1099INT: [] },
      healthInsurance1095A: [],
      ctStateInfo: { ctTaxWithheld: 0 },
      filingStatus: 'Single'
    };

    try {
      const clientId = Math.random().toString(36).substr(2, 9);
      const res = await apiFetch('/api/clients', {
        method: 'POST',
        body: JSON.stringify({
          id: clientId,
          name: `${manualClient.firstName} ${manualClient.lastName}`,
          data: taxData
        })
      });
      if (!res.ok) throw new Error('Failed to create profile');
      setShowNewClientModal(false);
      setManualClient({ firstName: '', lastName: '', ssn: '' });
      await fetchClients();
      addNotification("New profile created", "success");
    } catch (err) {
      console.error("Failed to add manual client", err);
      addNotification("Error creating profile", "error");
    }
  };

  const addNote = async () => {
    if (!selectedClient || !newNote.trim() || !user) return;
    
    const note = {
      id: Math.random().toString(36).substr(2, 9),
      text: newNote,
      timestamp: new Date().toISOString()
    };
    
    const updatedData = {
      ...selectedClient.data,
      notes: [...(selectedClient.data.notes || []), note]
    };

    try {
      const res = await apiFetch(`/api/clients/${selectedClient.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: selectedClient.name,
          data: updatedData,
          action: 'Note Added'
        })
      });
      if (!res.ok) throw new Error('Failed to add note');
      setNewNote('');
      await fetchClients();
      addNotification("Note added", "success");
    } catch (err) {
      console.error("Failed to add note", err);
      addNotification("Error adding note", "error");
    }
  };

  const deleteNote = async (noteId: string) => {
    if (!selectedClient || !user) return;
    
    const updatedData = {
      ...selectedClient.data,
      notes: (selectedClient.data.notes || []).filter(n => n.id !== noteId)
    };

    try {
      const res = await apiFetch(`/api/clients/${selectedClient.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: selectedClient.name,
          data: updatedData,
          action: 'Note Deleted'
        })
      });
      if (!res.ok) throw new Error('Failed to delete note');
      await fetchClients();
      addNotification("Note deleted", "success");
    } catch (err) {
      console.error("Failed to delete note", err);
      addNotification("Error deleting note", "error");
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-yellow-500/20 border-t-yellow-500 rounded-full animate-spin" />
          <p className="text-gray-400 font-medium">Authenticating...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full glass-panel p-12 rounded-[40px] border border-white/5 shadow-2xl"
        >
          <div className="w-24 h-24 bg-yellow-500/10 rounded-3xl flex items-center justify-center mx-auto mb-8 border border-yellow-500/20">
            <ShieldCheck className="w-12 h-12 text-yellow-500" />
          </div>
          <h1 className="text-4xl font-bold text-white mb-4 tracking-tight">Secure Tax Vault</h1>
          <p className="text-gray-400 mb-10 leading-relaxed">
            Manage your tax documents, client profiles, and tasks securely with end-to-end encryption.
          </p>
          <div className="flex flex-col items-center gap-4">
            <AuthButton />
            <button 
              onClick={loginGuest}
              className="mt-4 text-sm text-gray-500 hover:text-yellow-500 transition-colors flex items-center gap-2"
            >
              <Ghost className="w-4 h-4" />
              Continue as Guest (Anonymous)
            </button>
          </div>
          <div className="mt-12 pt-8 border-t border-white/5">
            <p className="text-[10px] uppercase font-bold tracking-widest text-gray-600 mb-4">Powered by</p>
            <div className="flex justify-center gap-6 opacity-30 grayscale">
              <AppLogo size={24} />
              <Zap size={24} className="text-white" />
              <ShieldCheck size={24} className="text-white" />
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col data-grid">
      {/* Navigation */}
      <nav className="h-16 border-b border-white/10 bg-black/50 backdrop-blur-md px-6 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <AppLogo size={32} />
            <span className="font-serif text-xl font-bold tracking-tight gold-shimmer">TaxFill AI</span>
          </div>

          {/* Breadcrumbs */}
          <div className="hidden md:flex items-center gap-2 text-xs text-gray-500">
            <ChevronRight size={14} />
            <button onClick={() => { setView('dashboard'); setSelectedClient(null); }} className="hover:text-yellow-500 transition-colors">Dashboard</button>
            {selectedClient && (
              <>
                <ChevronRight size={14} />
                <span className="text-gray-300 font-medium">{selectedClient.name}</span>
              </>
            )}
            {view === 'assistant' && (
              <>
                <ChevronRight size={14} />
                <span className="text-gray-300 font-medium">Auto-fill Assistant</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative">
            <button 
              onClick={() => setIsShowingNotifications(!isShowingNotifications)}
              className="p-2 text-gray-400 hover:text-yellow-500 transition-all relative"
            >
              <Bell size={20} />
              {allTasks.filter(t => !t.completed && t.due_date && new Date(t.due_date) <= new Date()).length > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border border-black" />
              )}
            </button>

            <AnimatePresence>
              {isShowingNotifications && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute right-0 mt-2 w-80 glass-panel rounded-2xl border border-white/10 shadow-2xl overflow-hidden z-[100]"
                >
                  <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                    <h4 className="text-xs font-bold text-yellow-500 uppercase tracking-wider">Due Tasks</h4>
                    <span className="text-[10px] text-gray-500">{allTasks.filter(t => !t.completed && t.due_date && new Date(t.due_date) <= new Date()).length} Reminders</span>
                  </div>
                  <div className="max-h-96 overflow-y-auto custom-scrollbar p-2 space-y-2">
                    {allTasks.filter(t => !t.completed && t.due_date && new Date(t.due_date) <= new Date()).length > 0 ? (
                      allTasks.filter(t => !t.completed && t.due_date && new Date(t.due_date) <= new Date()).map(task => (
                        <button
                          key={task.id}
                          onClick={() => {
                            const client = clients.find(c => c.id === task.clientId);
                            if (client) {
                              setSelectedClient(client);
                              setView('dashboard');
                              setIsShowingNotifications(false);
                            }
                          }}
                          className="w-full text-left p-3 rounded-xl bg-white/5 border border-white/5 hover:border-yellow-500/30 transition-all group"
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center text-red-500 mt-0.5">
                              <Calendar size={14} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-gray-200 truncate group-hover:text-yellow-500 transition-colors">{task.title}</p>
                              <p className="text-[10px] text-gray-500 mt-0.5 truncate">Client: {task.client?.name || 'Unknown'}</p>
                              <p className="text-[10px] text-red-400 mt-1 font-medium">Due: {new Date(task.due_date!).toLocaleDateString()}</p>
                            </div>
                          </div>
                        </button>
                      ))
                    ) : (
                      <div className="py-8 text-center">
                        <CheckCircle2 size={24} className="text-gray-700 mx-auto mb-2" />
                        <p className="text-xs text-gray-600 italic">All caught up!</p>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <AuthButton />
          <button 
            onClick={connectGoogleDrive}
            className={cn(
              "text-xs font-bold px-4 py-2 rounded-full transition-all flex items-center gap-2",
              googleTokens ? "bg-green-500/10 text-green-500 border border-green-500/20" : "bg-blue-600/10 text-blue-400 border border-blue-600/20 hover:bg-blue-600/20"
            )}
          >
            <ShieldCheck size={14} />
            {googleTokens ? "Drive Connected" : "Connect Google Drive"}
          </button>
          <button 
            onClick={() => setView('dashboard')}
            className={cn(
              "text-sm font-medium px-4 py-2 rounded-full transition-all",
              view === 'dashboard' ? "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20" : "text-gray-400 hover:text-white"
            )}
          >
            Profiles
          </button>
          <button 
            onClick={() => setView('assistant')}
            className={cn(
              "text-sm font-medium px-4 py-2 rounded-full transition-all",
              view === 'assistant' ? "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20" : "text-gray-400 hover:text-white"
            )}
          >
            Auto-fill Assistant
          </button>
        </div>
      </nav>

      {/* Notifications */}
      <div className="fixed bottom-6 right-6 z-[200] flex flex-col gap-3 pointer-events-none">
        <AnimatePresence>
          {notifications.map((n) => (
            <motion.div
              key={n.id}
              initial={{ opacity: 0, x: 20, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 20, scale: 0.9 }}
              className={cn(
                "pointer-events-auto min-w-[300px] max-w-md p-4 rounded-2xl border shadow-2xl flex items-start gap-3",
                n.type === 'error' ? "bg-red-500/10 border-red-500/20 text-red-200" : 
                n.type === 'success' ? "bg-green-500/10 border-green-500/20 text-green-200" :
                "bg-blue-500/10 border-blue-500/20 text-blue-200"
              )}
            >
              <div className="mt-0.5">
                {n.type === 'error' ? <X size={18} className="text-red-500" /> : 
                 n.type === 'success' ? <CheckCircle2 size={18} className="text-green-500" /> :
                 <Zap size={18} className="text-blue-500" />}
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium leading-tight">{n.message}</p>
              </div>
              <button 
                onClick={() => setNotifications(prev => prev.filter(item => item.id !== n.id))}
                className="text-white/20 hover:text-white/50 transition-colors"
              >
                <X size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {showNewClientModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="glass-panel max-w-md w-full p-8 rounded-3xl border border-yellow-500/30 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xl font-bold gold-shimmer">Add New Client</h3>
                <button
                  onClick={() => setShowNewClientModal(false)}
                  title="New Client"
                  className="text-gray-500 hover:text-white"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="text-[10px] uppercase font-bold text-gray-500 mb-1 block">First Name</label>
                  <input 
                    type="text" 
                    className="w-full bg-black border border-white/10 rounded-xl p-3 text-sm text-white outline-none focus:border-yellow-500/50"
                    value={manualClient.firstName}
                    title="First Name"
                    aria-label="First Name"
                    onChange={e => setManualClient({...manualClient, firstName: e.target.value})}
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-gray-500 mb-1 block">Last Name</label>
                  <input 
                    type="text" 
                    className="w-full bg-black border border-white/10 rounded-xl p-3 text-sm text-white outline-none focus:border-yellow-500/50"
                    value={manualClient.lastName}
                    
                    onChange={e => setManualClient({...manualClient, lastName: e.target.value})}
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-gray-500 mb-1 block">SSN (Optional)</label>
                  <input 
                    type="text" 
                    placeholder="000-00-0000"
                    className="w-full bg-black border border-white/10 rounded-xl p-3 text-sm text-white outline-none focus:border-yellow-500/50"
                    value={manualClient.ssn}
                    onChange={e => setManualClient({...manualClient, ssn: e.target.value})}
                  />
                </div>
                <button 
                  onClick={addManualClient}
                  disabled={!manualClient.firstName || !manualClient.lastName}
                  className="w-full py-4 rounded-xl bg-yellow-500 text-black font-bold hover:bg-yellow-400 transition-all shadow-lg shadow-yellow-500/20 disabled:opacity-50 disabled:cursor-not-allowed mt-4"
                >
                  Create Profile
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {showMergeModal && pendingMergeSource && selectedClient && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="glass-panel max-w-md w-full p-8 rounded-3xl border border-yellow-500/30 shadow-2xl"
            >
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-yellow-500/20 rounded-full flex items-center justify-center text-yellow-500 mb-6">
                  <Merge size={32} />
                </div>
                <h3 className="text-xl font-bold mb-4 gold-shimmer">Confirm Profile Merge</h3>
                <p className="text-gray-400 text-sm mb-8">
                  You are about to merge <span className="text-white font-bold">{pendingMergeSource.name}</span> into <span className="text-white font-bold">{selectedClient.name}</span>.
                  <br /><br />
                  The source profile (<span className="text-yellow-500">{pendingMergeSource.name}</span>) will be <span className="text-red-500 font-bold uppercase">permanently deleted</span>.
                </p>
                <div className="flex gap-4 w-full">
                  <button 
                    onClick={() => {
                      setShowMergeModal(false);
                      setPendingMergeSource(null);
                    }}
                    className="flex-1 py-3 rounded-xl bg-white/5 text-gray-300 font-bold hover:bg-white/10 transition-all"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={executeMerge}
                    className="flex-1 py-3 rounded-xl bg-yellow-500 text-black font-bold hover:bg-yellow-400 transition-all shadow-lg shadow-yellow-500/20"
                  >
                    Confirm Merge
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <main className="flex-1 p-6 max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Profiles & Upload */}
        <div className="lg:col-span-4 space-y-6">
          <section className="glass-panel rounded-2xl p-6 gold-border-glow">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-yellow-500">
              <AppLogo size={20} />
              Import Documents
            </h2>
            <div 
              {...getRootProps()} 
              className={cn(
                "border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer",
                isDragActive ? "border-yellow-500 bg-yellow-500/10" : "border-white/10 hover:border-yellow-500/50 hover:bg-white/5",
                isUploading && "opacity-50 pointer-events-none"
              )}
            >
              <input {...getInputProps({ 'aria-label': 'Upload tax documents' })} />
              <div className="flex flex-col items-center gap-3">
                <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center">
                  {isUploading ? <AppLogo size={24} className="animate-pulse" /> : <Plus />}
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-200">
                    {isUploading ? "Analyzing documents..." : "Drop W-2s or 1099s here"}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">PDF, PNG, JPG supported</p>
                </div>
              </div>
            </div>
          </section>

          <section className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
            <div className="p-6 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2 text-yellow-500">
                <AppLogo size={20} />
                Client Profiles
              </h2>
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => setShowNewClientModal(true)}
                  className="p-1.5 bg-yellow-500 text-black rounded-lg hover:bg-yellow-400 transition-all shadow-lg shadow-yellow-500/20"
                  title="Add Client Manually"
                >
                  <Plus size={16} />
                </button>
                <span className="text-xs font-mono bg-white/5 px-2 py-1 rounded text-gray-500">{clients.length}</span>
              </div>
            </div>

            <div className="px-6 py-4 border-b border-white/10 bg-white/2 flex flex-col sm:flex-row gap-4 items-center justify-between">
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Filter by name or email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-lg py-2 pl-9 pr-4 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-yellow-500/50 transition-all"
                />
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none">
                  <User size={14} />
                </div>
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs text-gray-500 font-medium whitespace-nowrap">Form:</span>
                <select
                  value={formTypeFilter}
                  onChange={(e) => setFormTypeFilter(e.target.value)}
                  className="bg-white/5 border border-white/10 rounded-lg py-2 px-3 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-yellow-500/50 transition-all w-full sm:w-auto"
                >
                  <option value="all" className="bg-[#0a0a0a]">All Forms</option>
                  <option value="W-2" className="bg-[#0a0a0a]">W-2</option>
                  <option value="1099-INT" className="bg-[#0a0a0a]">1099-INT</option>
                  <option value="1095-A" className="bg-[#0a0a0a]">1095-A</option>
                </select>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs text-gray-500 font-medium whitespace-nowrap">Sort by:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'date' | 'name')}
                  className="bg-white/5 border border-white/10 rounded-lg py-2 px-3 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-yellow-500/50 transition-all w-full sm:w-auto"
                >
                  <option value="date" className="bg-[#0a0a0a]">Creation Date</option>
                  <option value="name" className="bg-[#0a0a0a]">Name</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-white/5 max-h-[500px] overflow-y-auto custom-scrollbar">
              {(() => {
                const filteredClients = clients
                  .filter(client => {
                    const matchesSearch = (client.name || '').toLowerCase().includes((searchQuery || '').toLowerCase()) ||
                                         (client.email || '').toLowerCase().includes((searchQuery || '').toLowerCase());
                    const matchesFormType = formTypeFilter === 'all' || 
                                           (client.data.files && client.data.files.some(f => f.type === formTypeFilter));
                    return matchesSearch && matchesFormType;
                  })
                  .sort((a, b) => {
                    if (sortBy === 'name') {
                      return a.name.localeCompare(b.name);
                    }
                    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
                  });

                return filteredClients.length === 0 ? (
                  <div className="p-12 text-center text-gray-500">
                    <p className="text-sm">{searchQuery ? "No matching profiles found" : "No profiles yet"}</p>
                  </div>
                ) : (
                  filteredClients.map((client) => (
                    <div
                      key={client.id}
                      onClick={() => {
                        if (mergeSourceId === 'selecting') {
                          if (client.id !== selectedClient?.id) {
                            handleManualMerge(client.id);
                          }
                        } else {
                          setSelectedClient(client);
                          setView('assistant');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          if (mergeSourceId === 'selecting') {
                            if (client.id !== selectedClient?.id) {
                              handleManualMerge(client.id);
                            }
                          } else {
                            setSelectedClient(client);
                            setView('assistant');
                          }
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      className={cn(
                        "w-full p-4 text-left hover:bg-white/5 transition-colors flex items-center justify-between group cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 focus-visible:ring-inset",
                        selectedClient?.id === client.id && "bg-yellow-500/5 border-l-4 border-yellow-500",
                        mergeSourceId === 'selecting' && client.id !== selectedClient?.id && "ring-2 ring-yellow-500 ring-inset bg-yellow-500/10"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-yellow-500/10 rounded-full flex items-center justify-center text-yellow-500 font-bold border border-yellow-500/20">
                          {(client.name || '?').charAt(0)}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-gray-200">{client.name || 'Unnamed Client'}</p>
                          <div className="flex items-center gap-2">
                            <p className="text-[10px] text-gray-500 uppercase tracking-tighter">
                              {mergeSourceId === 'selecting' && client.id !== selectedClient?.id ? "Click to Merge" : new Date(client.created_at).toLocaleDateString()}
                            </p>
                            {client.data.files && client.data.files.length > 0 && (
                              <>
                                <span className="w-1 h-1 bg-white/10 rounded-full" />
                                <div className="flex gap-1">
                                  {Array.from(new Set(client.data.files.map(f => f.type))).map(type => (
                                    <span key={type} className="text-[8px] px-1.5 py-0.5 bg-yellow-500/10 text-yellow-500 border border-yellow-500/20 rounded uppercase font-bold">
                                      {type}
                                    </span>
                                  ))}
                                </div>
                              </>
                            )}
                            {client.email && (
                              <>
                                <span className="w-1 h-1 bg-white/10 rounded-full" />
                                <p className="text-[10px] text-gray-500 lowercase tracking-tighter truncate max-w-[150px]">
                                  {client.email}
                                </p>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        {mergeSourceId !== 'selecting' && (
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteClient(client.id);
                            }}
                            className="p-2 text-gray-500 hover:text-red-500 rounded-md hover:bg-red-500/10 transition-colors"
                            aria-label="Delete profile"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                        <ChevronRight size={16} className="text-gray-600" />
                      </div>
                    </div>
                  ))
                );
              })()}
            </div>
          </section>
        </div>

        {/* Right Column: Details / Assistant */}
        <div className="lg:col-span-8">
          <AnimatePresence mode="wait">
            {!selectedClient ? (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="h-full flex flex-col items-center justify-center glass-panel rounded-2xl border border-dashed border-white/10 p-12 text-center relative overflow-hidden"
              >
                {/* Background Image */}
                <div 
                  className="absolute inset-0 z-0 opacity-30 pointer-events-none"
                  style={{ 
                    backgroundImage: 'url("https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&q=80&w=1000")',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center'
                  }}
                />
                
                <div className="relative z-10 flex flex-col items-center">
                  <div className="w-24 h-24 bg-transparent rounded-full flex items-center justify-center mb-6 overflow-hidden">
                    <img src="/logo.png" alt="Logo" className="w-full h-full object-contain" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.src = 'https://picsum.photos/seed/taxlogo/200/200'; }} />
                  </div>
                  <h3 className="text-2xl font-serif font-bold mb-2 gold-shimmer">Ready to File?</h3>
                  <p className="text-gray-400 max-w-md mb-8">
                    Upload your tax documents to extract information automatically. 
                    We'll help you transfer the data to your favorite tax filing site.
                  </p>
                  <div className="grid grid-cols-3 gap-4 w-full max-w-lg">
                    {['FreeTaxUSA', 'TurboTax', 'OLT'].map(site => (
                      <div key={site} className="p-4 border border-white/5 rounded-xl bg-white/5 text-xs font-bold text-gray-600 grayscale opacity-50">
                        {site}
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={selectedClient.id}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => setSelectedClient(null)}
                      className="p-2 hover:bg-white/10 rounded-full transition-colors"
                    >
                      <ArrowLeft size={20} />
                    </button>
                    <div>
                      <h2 className="text-2xl font-serif font-bold gold-shimmer">{selectedClient.name}</h2>
                      <p className="text-xs text-gray-500 uppercase tracking-widest font-bold">Client Profile ID: {selectedClient.id}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedClient.driveFileId && (
                      <a 
                        href={`https://drive.google.com/file/d/${selectedClient.driveFileId}/view`} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600/10 text-blue-400 hover:bg-blue-600/20 transition-all border border-blue-600/20"
                      >
                        <ExternalLink size={14} />
                        View in Drive
                      </a>
                    )}
                    <button 
                      onClick={() => quickUploadInputRef.current?.click()}
                      disabled={isQuickUploading}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-white/10 text-gray-300 hover:bg-white/20 transition-all border border-white/10"
                    >
                      {isQuickUploading ? <AppLogo size={14} className="animate-pulse" /> : <Plus size={14} />}
                      {isQuickUploading ? 'Processing...' : 'Add Document'}
                    </button>
                    <input 
                      type="file" 
                      ref={quickUploadInputRef} 
                      onChange={handleQuickUpload} 
                      className="hidden" 
                      accept=".pdf,.png,.jpg,.jpeg"
                    />
                    <button 
                      onClick={() => {
                        const url = generateBookmarklet();
                        const a = document.createElement('a');
                        a.href = url;
                        a.innerText = 'Drag this to bookmarks bar';
                        alert('TaxFill AI: Drag the "Magic Fill" button that will appear below to your bookmarks bar, then click it while on FreeTaxUSA or TurboTax!');
                      }}
                      className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-500/20"
                    >
                      <AppLogo size={14} />
                      Magic Fill Tool
                    </button>
                    <button 
                      onClick={() => {
                        if (isEditingProfile) {
                          saveProfile();
                        } else {
                          setEditData(selectedClient.data);
                          setIsEditingProfile(true);
                        }
                      }}
                      className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all",
                        isEditingProfile ? "bg-green-600 text-white" : "bg-white/10 text-gray-300 hover:bg-white/20"
                      )}
                    >
                      {isEditingProfile ? <Check size={14} /> : <Edit3 size={14} />}
                      {isEditingProfile ? 'Save Changes' : 'Edit Profile'}
                    </button>
                    <button 
                      onClick={() => setMergeSourceId(mergeSourceId ? null : 'selecting')}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 transition-all border border-yellow-500/20"
                    >
                      <Merge size={14} />
                      Merge Into This
                    </button>
                  </div>
                </div>

                {/* Guided Mode Alert */}
                {guidedFieldIndex >= 0 && guidedFieldIndex < GUIDED_FIELDS.length && (
                  <div className="p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-2xl flex items-center justify-between mb-6 animate-pulse">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-yellow-500 rounded-full flex items-center justify-center text-black font-bold">
                        {guidedFieldIndex + 1}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-yellow-500">Guided Mode: Copying {GUIDED_FIELDS[guidedFieldIndex].label}</p>
                        <p className="text-xs text-yellow-400/80">Value: {GUIDED_FIELDS[guidedFieldIndex].value}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => {
                          copyToClipboard(GUIDED_FIELDS[guidedFieldIndex].value?.toString() || '', GUIDED_FIELDS[guidedFieldIndex].id);
                          if (guidedFieldIndex < GUIDED_FIELDS.length - 1) {
                            setGuidedFieldIndex(guidedFieldIndex + 1);
                          } else {
                            setGuidedFieldIndex(-1);
                            alert('TaxFill AI: Guided copy complete!');
                          }
                        }}
                        className="bg-yellow-500 text-black px-4 py-2 rounded-lg text-xs font-bold hover:bg-yellow-400"
                      >
                        Copy & Next
                      </button>
                      <button 
                        onClick={() => setGuidedFieldIndex(-1)}
                        className="text-xs text-gray-500 hover:text-white"
                      >
                        Exit
                      </button>
                    </div>
                  </div>
                )}

                {/* Magic Fill Bookmarklet UI */}
                <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl mb-6">
                  <div className="flex items-start gap-3">
                    <AppLogo size={18} />
                    <div className="flex-1">
                      <p className="text-sm font-bold text-emerald-500">Magic Fill Bookmarklet</p>
                      <p className="text-xs text-emerald-400/80 mt-1 mb-4">
                        Drag the button below to your browser's bookmarks bar. 
                        When you are on a tax site, click the bookmark to auto-populate fields.
                      </p>
                      <div className="flex items-center gap-4">
                        <a 
                          href={generateBookmarklet()}
                          onClick={(e) => e.preventDefault()}
                          className="bg-emerald-600 text-white px-6 py-3 rounded-xl text-sm font-bold cursor-move shadow-xl shadow-emerald-500/20 border border-emerald-400/30"
                          draggable
                        >
                          Magic Fill: {selectedClient.name}
                        </a>
                        <button 
                          onClick={() => setGuidedFieldIndex(0)}
                          className="text-xs font-bold text-gray-400 hover:text-white underline underline-offset-4"
                        >
                          Or use Guided Copy Mode
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {mergeSourceId === 'selecting' && (
                  <div className="mb-6 p-4 glass-panel rounded-2xl border border-yellow-500/30 animate-pulse">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-bold text-yellow-500">Select a profile from the sidebar to merge into {selectedClient.name}</p>
                      <button onClick={() => setMergeSourceId(null)} className="text-xs text-gray-500 hover:text-white">Cancel</button>
                    </div>
                  </div>
                )}

                {/* Conflict Alert */}
                {logs[0]?.action === 'Profile Auto-Merged' && logs[0]?.details.includes('Conflicts') && (
                  <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-start gap-3 mb-6">
                    <AppLogo size={18} />
                    <div>
                      <p className="text-sm font-bold text-red-500">Auto-Merge Conflicts Detected</p>
                      <p className="text-xs text-red-400/80 mt-1">
                        Recent document upload detected differences from existing profile. 
                        Newer data was prioritized. Please review the logs below for details.
                      </p>
                    </div>
                  </div>
                )}

                {/* Tax Field Mapping Section */}
                <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow mb-6">
                  <div className="p-4 bg-yellow-500/10 border-b border-yellow-500/20 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AppLogo size={16} />
                      <h3 className="text-sm font-bold text-yellow-500">Tax Field Mapping (Extracted)</h3>
                    </div>
                    <div className="flex items-center gap-2">
                       <span className="text-[10px] text-gray-500 uppercase font-bold">Auto-Mapped by Gemini</span>
                    </div>
                  </div>
                  <div className="p-6">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                      {/* Income Mapping */}
                      <div className="space-y-4">
                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/5 pb-2">Income Sources</h4>
                        <div className="space-y-3">
                          {selectedClient.data.income.w2.map((w2, i) => (
                            <div key={`w2-${i}`} className="p-3 bg-white/5 rounded-xl border border-white/5">
                              <p className="text-[10px] text-yellow-500 font-bold uppercase mb-1">W-2: {w2.employerName}</p>
                              <div className="flex justify-between items-center">
                                <span className="text-xs text-gray-400">Wages</span>
                                <span className="text-xs font-mono text-white">${w2.wages.toLocaleString()}</span>
                              </div>
                            </div>
                          ))}
                          {selectedClient.data.income.interest1099INT.map((int, i) => (
                            <div key={`int-${i}`} className="p-3 bg-white/5 rounded-xl border border-white/5">
                              <p className="text-[10px] text-yellow-500 font-bold uppercase mb-1">1099-INT: {int.payerName}</p>
                              <div className="flex justify-between items-center">
                                <span className="text-xs text-gray-400">Interest</span>
                                <span className="text-xs font-mono text-white">${int.interestIncome.toLocaleString()}</span>
                              </div>
                            </div>
                          ))}
                          {selectedClient.data.income.w2.length === 0 && selectedClient.data.income.interest1099INT.length === 0 && (
                            <p className="text-xs text-gray-600 italic">No income sources mapped</p>
                          )}
                        </div>
                      </div>

                      {/* Deductions Mapping */}
                      <div className="space-y-4">
                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/5 pb-2">Deductions</h4>
                        <div className="space-y-3">
                          {selectedClient.data.deductions?.map((ded, i) => (
                            <div key={`ded-${i}`} className="p-3 bg-white/5 rounded-xl border border-white/5">
                              <p className="text-[10px] text-yellow-500 font-bold uppercase mb-1">{ded.type}</p>
                              <div className="flex justify-between items-center">
                                <span className="text-xs text-gray-400 truncate mr-2">{ded.description || 'No description'}</span>
                                <span className="text-xs font-mono text-white">${ded.amount.toLocaleString()}</span>
                              </div>
                            </div>
                          ))}
                          {(!selectedClient.data.deductions || selectedClient.data.deductions.length === 0) && (
                            <p className="text-xs text-gray-600 italic">No deductions mapped</p>
                          )}
                        </div>
                      </div>

                      {/* Credits Mapping */}
                      <div className="space-y-4">
                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/5 pb-2">Tax Credits</h4>
                        <div className="space-y-3">
                          {selectedClient.data.credits?.map((cred, i) => (
                            <div key={`cred-${i}`} className="p-3 bg-white/5 rounded-xl border border-white/5">
                              <p className="text-[10px] text-yellow-500 font-bold uppercase mb-1">{cred.type}</p>
                              <div className="flex justify-between items-center">
                                <span className="text-xs text-gray-400 truncate mr-2">{cred.description || 'No description'}</span>
                                <span className="text-xs font-mono text-white">${cred.amount.toLocaleString()}</span>
                              </div>
                            </div>
                          ))}
                          {(!selectedClient.data.credits || selectedClient.data.credits.length === 0) && (
                            <p className="text-xs text-gray-600 italic">No credits mapped</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                  {/* Personal Information */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex items-center gap-2">
                      <AppLogo size={16} />
                      <h3 className="text-sm font-bold text-yellow-500">Personal Information</h3>
                    </div>
                    <div className="p-4 space-y-1">
                      <FieldRow 
                        label="First Name" 
                        value={isEditingProfile ? editData?.personalInfo?.firstName : selectedClient.data.personalInfo?.firstName} 
                        id="fname" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), firstName: val}}) : undefined}
                      />
                      <FieldRow 
                        label="Last Name" 
                        value={isEditingProfile ? editData?.personalInfo?.lastName : selectedClient.data.personalInfo?.lastName} 
                        id="lname" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), lastName: val}}) : undefined}
                      />
                      <FieldRow 
                        label="SSN" 
                        value={isEditingProfile ? editData?.personalInfo?.ssn : selectedClient.data.personalInfo?.ssn} 
                        id="ssn" 
                        type="ssn" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), ssn: val}}) : undefined}
                      />
                      <FieldRow 
                        label="Date of Birth" 
                        value={isEditingProfile ? editData?.personalInfo?.dob : selectedClient.data.personalInfo?.dob} 
                        id="dob" 
                        type="dob" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), dob: val}}) : undefined}
                      />
                      <FieldRow 
                        label="Address" 
                        value={isEditingProfile ? editData?.personalInfo?.address : selectedClient.data.personalInfo?.address} 
                        id="addr" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), address: val}}) : undefined}
                      />
                      <FieldRow 
                        label="City" 
                        value={isEditingProfile ? editData?.personalInfo?.city : selectedClient.data.personalInfo?.city} 
                        id="city" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), city: val}}) : undefined}
                      />
                      <FieldRow 
                        label="State" 
                        value={isEditingProfile ? editData?.personalInfo?.state : selectedClient.data.personalInfo?.state} 
                        id="state" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), state: val}}) : undefined}
                      />
                      <FieldRow 
                        label="ZIP" 
                        value={isEditingProfile ? editData?.personalInfo?.zip : selectedClient.data.personalInfo?.zip} 
                        id="zip" 
                        type="zip" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, personalInfo: {...(editData!.personalInfo || { firstName: '', lastName: '', ssn: '', dob: '', occupation: '', address: '', city: '', state: '', zip: '' }), zip: val}}) : undefined}
                      />
                      <FieldRow 
                        label="Filing Status" 
                        value={isEditingProfile ? editData?.filingStatus : selectedClient.data.filingStatus} 
                        id="status" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, filingStatus: val as any}) : undefined}
                      />
                    </div>
                  </div>

                  {/* Credentials Section */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AppLogo size={16} />
                        <h3 className="text-sm font-bold text-yellow-500">Login Credentials</h3>
                      </div>
                      <button 
                        onClick={() => setIsEditingCreds(!isEditingCreds)}
                        className="text-[10px] font-bold text-yellow-500 hover:text-yellow-400 uppercase tracking-wider"
                      >
                        {isEditingCreds ? 'Cancel' : '+ Add New'}
                      </button>
                    </div>
                    <div className="p-4 space-y-4">
                      {isEditingCreds && (
                        <div className="space-y-3 p-3 bg-white/5 rounded-xl border border-white/10 mb-4">
                          <input 
                            type="text" 
                            placeholder="Site (e.g. FreeTaxUSA)" 
                            className="w-full bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50"
                            value={newCred.site}
                            onChange={e => setNewCred({...newCred, site: e.target.value})}
                          />
                          <input 
                            type="text" 
                            placeholder="Username" 
                            className="w-full bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50"
                            value={newCred.username}
                            onChange={e => setNewCred({...newCred, username: e.target.value})}
                          />
                          <input 
                            type="password" 
                            placeholder="Password" 
                            className="w-full bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50"
                            value={newCred.password}
                            onChange={e => setNewCred({...newCred, password: e.target.value})}
                          />
                          <button 
                            onClick={addCredential}
                            className="w-full bg-yellow-500 text-black font-bold py-2 rounded-lg text-xs hover:bg-yellow-400 transition-all"
                          >
                            Save Credential
                          </button>
                        </div>
                      )}
                      {selectedClient.data.credentials?.length ? (
                        selectedClient.data.credentials.map((cred, idx) => (
                          <div key={idx} className="space-y-1 pb-4 last:pb-0 border-b last:border-0 border-white/5">
                            <p className="text-xs font-bold text-yellow-500 mb-2">{cred.site}</p>
                            <FieldRow label="Username" value={cred.username} id={`cred-user-${idx}`} />
                            <FieldRow label="Password" value={cred.password ? '••••••••' : '—'} id={`cred-pass-${idx}`} />
                          </div>
                        ))
                      ) : (
                        !isEditingCreds && <p className="text-xs text-gray-600 italic">No credentials saved</p>
                      )}
                    </div>
                  </div>

                  {/* CT State Info */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-yellow-500/10 border-b border-yellow-500/20 flex items-center gap-2">
                      <AppLogo size={16} />
                      <h3 className="text-sm font-bold text-yellow-500">Connecticut (CT) State Info</h3>
                    </div>
                    <div className="p-4 space-y-1">
                      <FieldRow 
                        label="CT Tax Withheld" 
                        value={isEditingProfile ? editData?.ctStateInfo.ctTaxWithheld : selectedClient.data.ctStateInfo?.ctTaxWithheld} 
                        id="ct-withheld" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, ctStateInfo: {...editData!.ctStateInfo, ctTaxWithheld: parseFloat(val) || 0}}) : undefined}
                      />
                      <FieldRow 
                        label="CT Adjusted Gross Income" 
                        value={isEditingProfile ? editData?.ctStateInfo.ctAdjustedGrossIncome : selectedClient.data.ctStateInfo?.ctAdjustedGrossIncome} 
                        id="ct-agi" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, ctStateInfo: {...editData!.ctStateInfo, ctAdjustedGrossIncome: parseFloat(val) || 0}}) : undefined}
                      />
                      <FieldRow 
                        label="CT Property Tax Credit" 
                        value={isEditingProfile ? editData?.ctStateInfo.ctPropertyTaxCredit : selectedClient.data.ctStateInfo?.ctPropertyTaxCredit} 
                        id="ct-prop" 
                        onEdit={isEditingProfile ? (val) => setEditData({...editData!, ctStateInfo: {...editData!.ctStateInfo, ctPropertyTaxCredit: parseFloat(val) || 0}}) : undefined}
                      />
                    </div>
                  </div>

                  {/* Notes Section */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileText size={16} className="text-yellow-500" />
                        <h3 className="text-sm font-bold text-yellow-500">Client Notes</h3>
                      </div>
                    </div>
                    <div className="p-4 space-y-4">
                      <div className="flex gap-2">
                        <input 
                          type="text" 
                          placeholder="Type a note..." 
                          className="flex-1 bg-black border border-white/10 rounded-xl p-3 text-xs text-white outline-none focus:border-yellow-500/50"
                          value={newNote}
                          onChange={e => setNewNote(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && addNote()}
                        />
                        <button 
                          onClick={addNote}
                          className="bg-yellow-500 text-black px-4 rounded-xl hover:bg-yellow-400 transition-all"
                        >
                          <Plus size={18} />
                        </button>
                      </div>
                      <div className="space-y-3 max-h-60 overflow-y-auto custom-scrollbar pr-2">
                        {selectedClient.data.notes?.length ? (
                          [...(selectedClient.data.notes || [])].reverse().map((note) => (
                            <div key={note.id} className="group p-3 bg-white/5 rounded-xl border border-white/5 hover:border-white/10 transition-all relative">
                              <p className="text-xs text-gray-300 pr-6">{note.text}</p>
                              <div className="flex items-center justify-between mt-2">
                                <span className="text-[10px] text-gray-500">{new Date(note.timestamp).toLocaleString()}</span>
                                <button 
                                  onClick={() => deleteNote(note.id)}
                                  className="opacity-0 group-hover:opacity-100 p-1 text-red-500 hover:bg-red-500/10 rounded transition-all"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-gray-600 italic text-center py-4">No notes added yet</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Files Section */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Upload size={16} className="text-yellow-500" />
                        <h3 className="text-sm font-bold text-yellow-500">Uploaded Documents</h3>
                      </div>
                      <span className="text-[10px] font-mono bg-white/5 px-2 py-1 rounded text-gray-500">
                        {selectedClient.data.files?.length || 0} Files
                      </span>
                    </div>
                    <div className="p-4 space-y-3">
                      {selectedClient.data.files?.length ? (
                        [...(selectedClient.data.files || [])].reverse().map((file) => (
                          <div key={file.id} className="flex items-center justify-between p-3 bg-white/5 rounded-xl border border-white/5 hover:border-white/10 transition-all">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-yellow-500/10 rounded-lg flex items-center justify-center text-yellow-500">
                                <FileText size={16} />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-gray-200">{file.name}</p>
                                <div className="flex items-center gap-2">
                                  <span className="text-[9px] px-1.5 py-0.5 bg-yellow-500/10 text-yellow-500 border border-yellow-500/20 rounded uppercase font-bold">
                                    {file.type}
                                  </span>
                                  <span className="text-[10px] text-gray-500">
                                    {new Date(file.timestamp).toLocaleDateString()}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <button 
                              onClick={() => {
                                if (confirm("Remove this file record? (Does not delete data)")) {
                                  const updatedData = {
                                    ...selectedClient.data,
                                    files: (selectedClient.data.files || []).filter(f => f.id !== file.id)
                                  };
                                  apiFetch(`/api/clients/${selectedClient.id}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({
                                      name: selectedClient.name,
                                      data: updatedData,
                                      action: 'File Record Removed'
                                    })
                                  }).then(() => fetchClients());
                                }
                              }}
                              className="p-1.5 text-gray-500 hover:text-red-500 transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-gray-600 italic text-center py-4">No documents tracked for this profile</p>
                      )}
                    </div>
                  </div>

                  {/* Task Management Section */}
                  <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ListTodo size={16} className="text-yellow-500" />
                        <h3 className="text-sm font-bold text-yellow-500">Task Management</h3>
                      </div>
                      <button 
                        onClick={() => {
                          if (isAddingTask) {
                            setIsAddingTask(false);
                            setEditingTask(null);
                            setNewTask({ title: '', description: '', due_date: '' });
                          } else {
                            setIsAddingTask(true);
                          }
                        }}
                        className="text-[10px] font-bold text-yellow-500 hover:text-yellow-400 uppercase tracking-wider"
                      >
                        {isAddingTask ? 'Cancel' : '+ Add Task'}
                      </button>
                    </div>
                    <div className="p-4 space-y-4">
                      {isAddingTask && (
                        <div className="space-y-3 p-3 bg-white/5 rounded-xl border border-white/10 mb-4">
                          <h4 className="text-[10px] uppercase font-bold text-gray-500">{editingTask ? 'Edit Task' : 'New Task'}</h4>
                          <input 
                            type="text" 
                            placeholder="Task Title" 
                            className="w-full bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50"
                            value={newTask.title}
                            onChange={e => setNewTask({...newTask, title: e.target.value})}
                          />
                          <textarea 
                            placeholder="Description (optional)" 
                            className="w-full bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50 min-h-[60px]"
                            value={newTask.description}
                            onChange={e => setNewTask({...newTask, description: e.target.value})}
                          />
                          <div className="flex items-center gap-2">
                            <Calendar size={14} className="text-gray-500" />
                            <input 
                              type="date" 
                              className="bg-black border border-white/10 rounded-lg p-2 text-xs text-white outline-none focus:border-yellow-500/50 flex-1"
                              value={newTask.due_date}
                              onChange={e => setNewTask({...newTask, due_date: e.target.value})}
                            />
                            <button 
                              onClick={() => setNewTask({...newTask, due_date: new Date().toISOString().split('T')[0]})}
                              className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[10px] font-bold text-gray-400 hover:text-yellow-500 transition-all"
                            >
                              Today
                            </button>
                          </div>
                          <button 
                            onClick={saveTask}
                            className="w-full bg-yellow-500 text-black font-bold py-2 rounded-lg text-xs hover:bg-yellow-400 transition-all"
                          >
                            {editingTask ? 'Update Task' : 'Create Task'}
                          </button>
                        </div>
                      )}
                      <div className="space-y-3 max-h-80 overflow-y-auto custom-scrollbar pr-2">
                        {tasks.length ? (
                          tasks.map((task) => (
                            <div key={task.id} className={cn(
                              "group p-3 bg-white/5 rounded-xl border transition-all relative",
                              task.completed ? "border-green-500/20 opacity-60" : "border-white/5 hover:border-white/10"
                            )}>
                              <div className="flex items-start gap-3">
                                <button 
                                  onClick={() => toggleTask(task)}
                                  className={cn(
                                    "mt-0.5 transition-colors",
                                    task.completed ? "text-green-500" : "text-gray-500 hover:text-yellow-500"
                                  )}
                                >
                                  {task.completed ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                                </button>
                                <div className="flex-1">
                                  <h4 className={cn(
                                    "text-sm font-bold",
                                    task.completed ? "text-gray-500 line-through" : "text-gray-200"
                                  )}>
                                    {task.title}
                                  </h4>
                                  {task.description && (
                                    <p className="text-xs text-gray-500 mt-1">{task.description}</p>
                                  )}
                                  <div className="flex items-center gap-4 mt-2">
                                    {task.due_date && (
                                      <div className="flex items-center gap-1 text-[10px] text-gray-500">
                                        <Calendar size={10} />
                                        <span>Due: {new Date(task.due_date).toLocaleDateString()}</span>
                                      </div>
                                    )}
                                    <span className="text-[10px] text-gray-600">
                                      Created: {new Date(task.created_at).toLocaleDateString()}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                                  <button 
                                    onClick={() => startEditingTask(task)}
                                    className="p-1 text-blue-400 hover:bg-blue-400/10 rounded transition-all"
                                    title="Edit Task"
                                  >
                                    <Edit3 size={14} />
                                  </button>
                                  <button 
                                    onClick={() => deleteTask(task.id)}
                                    className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-all"
                                    title="Delete Task"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))
                        ) : (
                          !isAddingTask && <p className="text-xs text-gray-600 italic text-center py-4">No tasks assigned yet</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Income Info */}
                  <div className="space-y-6">
                    {/* W-2s */}
                    <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                      <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <AppLogo size={16} />
                          <h3 className="text-sm font-bold text-yellow-500">W-2 Income</h3>
                        </div>
                        {isEditingProfile && (
                          <button 
                            onClick={() => {
                              const newW2s = [...(editData?.income.w2 || []), { employerName: '', employerEin: '', wages: 0, fedTaxWithheld: 0, stateTaxWithheld: 0, stateName: '' }];
                              setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                            }}
                            className="text-[10px] font-bold text-yellow-500 hover:text-yellow-400 uppercase tracking-wider"
                          >
                            + Add W-2
                          </button>
                        )}
                      </div>
                      <div className="p-4 space-y-4">
                        {(isEditingProfile ? editData?.income.w2 : selectedClient.data.income?.w2)?.length ? (
                          (isEditingProfile ? editData?.income.w2 : selectedClient.data.income.w2)!.map((w2, idx) => (
                            <div key={idx} className="space-y-1 pb-4 last:pb-0 border-b last:border-0 border-white/5">
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-xs font-bold text-yellow-500">W-2 Entry #{idx + 1}</p>
                                {isEditingProfile && (
                                  <button 
                                    onClick={() => {
                                      const newW2s = editData!.income.w2.filter((_, i) => i !== idx);
                                      setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                    }}
                                    className="text-red-500 hover:text-red-400 p-1"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                              <FieldRow 
                                label="Employer Name" 
                                value={w2.employerName} 
                                id={`w2-name-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newW2s = [...editData!.income.w2];
                                  newW2s[idx] = {...newW2s[idx], employerName: val};
                                  setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                } : undefined}
                              />
                              <FieldRow 
                                label="Employer EIN" 
                                value={w2.employerEin} 
                                id={`w2-ein-${idx}`} 
                                type="ein" 
                                onEdit={isEditingProfile ? (val) => {
                                  const newW2s = [...editData!.income.w2];
                                  newW2s[idx] = {...newW2s[idx], employerEin: val};
                                  setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                } : undefined}
                              />
                              <FieldRow 
                                label="Wages (Box 1)" 
                                value={w2.wages} 
                                id={`w2-wages-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newW2s = [...editData!.income.w2];
                                  newW2s[idx] = {...newW2s[idx], wages: parseFloat(val) || 0};
                                  setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                } : undefined}
                              />
                              <FieldRow 
                                label="Fed Tax (Box 2)" 
                                value={w2.fedTaxWithheld} 
                                id={`w2-fed-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newW2s = [...editData!.income.w2];
                                  newW2s[idx] = {...newW2s[idx], fedTaxWithheld: parseFloat(val) || 0};
                                  setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                } : undefined}
                              />
                              <FieldRow 
                                label="State Tax (Box 17)" 
                                value={w2.stateTaxWithheld} 
                                id={`w2-state-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newW2s = [...editData!.income.w2];
                                  newW2s[idx] = {...newW2s[idx], stateTaxWithheld: parseFloat(val) || 0};
                                  setEditData({...editData!, income: {...editData!.income, w2: newW2s}});
                                } : undefined}
                              />
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-gray-600 italic">No W-2 data found</p>
                        )}
                      </div>
                    </div>

                    {/* 1099-INT */}
                    <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                      <div className="p-4 bg-white/5 border-b border-white/10 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AppLogo size={16} />
                          <h3 className="text-sm font-bold text-yellow-500">1099-INT Interest</h3>
                        </div>
                        {isEditingProfile && (
                          <button 
                            onClick={() => {
                              const newInts = [...(editData?.income.interest1099INT || []), { payerName: '', interestIncome: 0 }];
                              setEditData({...editData!, income: {...editData!.income, interest1099INT: newInts}});
                            }}
                            className="text-[10px] font-bold text-yellow-500 hover:text-yellow-400 uppercase tracking-wider"
                          >
                            + Add 1099-INT
                          </button>
                        )}
                      </div>
                      <div className="p-4 space-y-4">
                        {(isEditingProfile ? editData?.income.interest1099INT : selectedClient.data.income?.interest1099INT)?.length ? (
                          (isEditingProfile ? editData?.income.interest1099INT : selectedClient.data.income.interest1099INT)!.map((int, idx) => (
                            <div key={idx} className="space-y-1 pb-4 last:pb-0 border-b last:border-0 border-white/5">
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-xs font-bold text-yellow-500">1099-INT Entry #{idx + 1}</p>
                                {isEditingProfile && (
                                  <button 
                                    onClick={() => {
                                      const newInts = editData!.income.interest1099INT.filter((_, i) => i !== idx);
                                      setEditData({...editData!, income: {...editData!.income, interest1099INT: newInts}});
                                    }}
                                    className="text-red-500 hover:text-red-400 p-1"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                              <FieldRow 
                                label="Payer Name" 
                                value={int.payerName} 
                                id={`int-payer-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newInts = [...editData!.income.interest1099INT];
                                  newInts[idx] = {...newInts[idx], payerName: val};
                                  setEditData({...editData!, income: {...editData!.income, interest1099INT: newInts}});
                                } : undefined}
                              />
                              <FieldRow 
                                label="Interest Income" 
                                value={int.interestIncome} 
                                id={`int-val-${idx}`} 
                                onEdit={isEditingProfile ? (val) => {
                                  const newInts = [...editData!.income.interest1099INT];
                                  newInts[idx] = {...newInts[idx], interestIncome: parseFloat(val) || 0};
                                  setEditData({...editData!, income: {...editData!.income, interest1099INT: newInts}});
                                } : undefined}
                              />
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-gray-600 italic">No 1099-INT data found</p>
                        )}
                      </div>
                    </div>

                    {/* 1095-A */}
                    <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                      <div className="p-4 bg-emerald-500/10 border-b border-emerald-500/20 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AppLogo size={16} />
                          <h3 className="text-sm font-bold text-emerald-500">Form 1095-A: Health Insurance Marketplace</h3>
                        </div>
                        {isEditingProfile && (
                          <button 
                            onClick={() => {
                              const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "Annual Total"];
                              const newForm = {
                                marketplaceId: '',
                                policyNumber: '',
                                issuerName: '',
                                recipientName: '',
                                recipientSsn: '',
                                recipientDob: '',
                                spouseName: '',
                                spouseSsn: '',
                                spouseDob: '',
                                policyStartDate: '',
                                policyTerminationDate: '',
                                recipientAddress: { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' },
                                coveredIndividuals: [],
                                monthlyData: months.map(m => ({ month: m, enrollmentPremiums: 0, slcspPremium: 0, advancePayment: 0 }))
                              };
                              const currentForms = editData?.healthInsurance1095A || [];
                              setEditData({ ...editData!, healthInsurance1095A: [...currentForms, newForm] });
                            }}
                            className="text-[10px] bg-emerald-500 text-white px-3 py-1 rounded-lg hover:bg-emerald-400 transition-all flex items-center gap-1 shadow-sm"
                          >
                            <Plus size={12} /> Add Form
                          </button>
                        )}
                      </div>
                      <div className="p-4 space-y-6">
                        {(isEditingProfile ? (editData?.healthInsurance1095A || []) : (selectedClient.data.healthInsurance1095A || [])).length ? (
                          (isEditingProfile ? (editData?.healthInsurance1095A || []) : (selectedClient.data.healthInsurance1095A || [])).map((form, idx) => (
                            <div key={idx} className="space-y-4 pb-6 last:pb-0 border-b last:border-0 border-white/5 relative">
                              {isEditingProfile && (
                                <button 
                                  onClick={() => {
                                    const newForms = (editData?.healthInsurance1095A || []).filter((_, i) => i !== idx);
                                    setEditData({ ...editData!, healthInsurance1095A: newForms });
                                  }}
                                  className="absolute top-0 right-0 p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                                  title="Remove this form"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  <div className="space-y-1">
                                    <p className="text-[10px] uppercase font-bold text-emerald-500/60">Part 1: Recipient Information</p>
                                    <FieldRow 
                                      label="Marketplace ID" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.marketplaceId : form.marketplaceId} 
                                      id={`1095a-mid-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], marketplaceId: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Policy Number" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.policyNumber : form.policyNumber} 
                                      id={`1095a-pn-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], policyNumber: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Issuer Name" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.issuerName : form.issuerName} 
                                      id={`1095a-in-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], issuerName: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Recipient Name" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientName : form.recipientName} 
                                      id={`1095a-rn-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], recipientName: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Recipient SSN" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientSsn : form.recipientSsn} 
                                      id={`1095a-rssn-${idx}`} 
                                      type="ssn"
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], recipientSsn: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Recipient DOB" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientDob : form.recipientDob} 
                                      id={`1095a-rdob-${idx}`} 
                                      type="dob"
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], recipientDob: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Spouse Name" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.spouseName : form.spouseName} 
                                      id={`1095a-sn-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], spouseName: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Spouse SSN" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.spouseSsn : form.spouseSsn} 
                                      id={`1095a-sssn-${idx}`} 
                                      type="ssn"
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], spouseSsn: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Spouse DOB" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.spouseDob : form.spouseDob} 
                                      id={`1095a-sdob-${idx}`} 
                                      type="dob"
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], spouseDob: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Start Date" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.policyStartDate : form.policyStartDate} 
                                      id={`1095a-sd-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], policyStartDate: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="End Date" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.policyTerminationDate : form.policyTerminationDate} 
                                      id={`1095a-ed-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        new1095A[idx] = { ...new1095A[idx], policyTerminationDate: val };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <p className="text-[10px] uppercase font-bold text-emerald-500/60">Recipient Address</p>
                                    <FieldRow 
                                      label="Address" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.addressLine : form.recipientAddress?.addressLine} 
                                      id={`1095a-addr-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, addressLine: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="Apt/Unit" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.aptNumber : form.recipientAddress?.aptNumber} 
                                      id={`1095a-apt-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, aptNumber: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="City" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.city : form.recipientAddress?.city} 
                                      id={`1095a-city-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, city: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="State" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.state : form.recipientAddress?.state} 
                                      id={`1095a-st-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, state: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="ZIP" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.zip : form.recipientAddress?.zip} 
                                      id={`1095a-zip-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, zip: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                    <FieldRow 
                                      label="ZIP Ext" 
                                      value={isEditingProfile ? editData?.healthInsurance1095A?.[idx]?.recipientAddress?.zipExt : form.recipientAddress?.zipExt} 
                                      id={`1095a-zipext-${idx}`} 
                                      onEdit={isEditingProfile ? (val) => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentAddr = new1095A[idx].recipientAddress || { addressLine: '', aptNumber: '', city: '', state: '', zip: '', zipExt: '' };
                                        new1095A[idx] = { ...new1095A[idx], recipientAddress: { ...currentAddr, zipExt: val } };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      } : undefined}
                                    />
                                  </div>
                              </div>

                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <p className="text-[10px] uppercase font-bold text-emerald-500/60">Part 2: Covered Individuals</p>
                                  {isEditingProfile && (
                                    <button 
                                      onClick={() => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentIndividuals = new1095A[idx].coveredIndividuals || [];
                                        new1095A[idx] = { 
                                          ...new1095A[idx], 
                                          coveredIndividuals: [...currentIndividuals, { name: '', ssn: '', dob: '', coverageStartDate: '', coverageTerminationDate: '' }] 
                                        };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      }}
                                      className="text-[10px] bg-emerald-500/10 text-emerald-500 px-2 py-1 rounded hover:bg-emerald-500/20 transition-all flex items-center gap-1"
                                    >
                                      <Plus size={10} /> Add Individual
                                    </button>
                                  )}
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-[10px] text-left border-collapse">
                                    <thead>
                                      <tr className="border-b border-white/10 text-gray-500">
                                        <th className="py-2 font-medium">Name</th>
                                        <th className="py-2 font-medium">SSN</th>
                                        <th className="py-2 font-medium">DOB</th>
                                        <th className="py-2 font-medium">Start Date</th>
                                        <th className="py-2 font-medium">End Date</th>
                                        {isEditingProfile && <th className="py-2 font-medium w-8"></th>}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {(isEditingProfile ? (editData?.healthInsurance1095A?.[idx]?.coveredIndividuals || []) : (form.coveredIndividuals || [])).map((person, pIdx) => (
                                        <tr key={pIdx} className="hover:bg-white/5 transition-colors">
                                          <td className="py-2 font-bold text-gray-300">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={person.name || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = [...(new1095A[idx].coveredIndividuals || [])];
                                                  newIndividuals[pIdx] = { ...person, name: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] font-bold text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : person.name}
                                          </td>
                                          <td className="py-2">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={person.ssn || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = [...(new1095A[idx].coveredIndividuals || [])];
                                                  newIndividuals[pIdx] = { ...person, ssn: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : (
                                              <div className="flex items-center justify-between gap-2">
                                                <span>{person.ssn}</span>
                                                <CopyButton text={person.ssn} fieldId={`1095a-${idx}-p-${pIdx}-s`} />
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-2">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={person.dob || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = [...(new1095A[idx].coveredIndividuals || [])];
                                                  newIndividuals[pIdx] = { ...person, dob: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : (
                                              <div className="flex items-center justify-between gap-2">
                                                <span>{person.dob}</span>
                                                <CopyButton text={person.dob} fieldId={`1095a-${idx}-p-${pIdx}-d`} />
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-2">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={person.coverageStartDate || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = [...(new1095A[idx].coveredIndividuals || [])];
                                                  newIndividuals[pIdx] = { ...person, coverageStartDate: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : (
                                              <div className="flex items-center justify-between gap-2">
                                                <span>{person.coverageStartDate}</span>
                                                <CopyButton text={person.coverageStartDate} fieldId={`1095a-${idx}-p-${pIdx}-st`} />
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-2">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={person.coverageTerminationDate || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = [...(new1095A[idx].coveredIndividuals || [])];
                                                  newIndividuals[pIdx] = { ...person, coverageTerminationDate: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : (
                                              <div className="flex items-center justify-between gap-2">
                                                <span>{person.coverageTerminationDate}</span>
                                                <CopyButton text={person.coverageTerminationDate} fieldId={`1095a-${idx}-p-${pIdx}-ed`} />
                                              </div>
                                            )}
                                          </td>
                                          {isEditingProfile && (
                                            <td className="py-2">
                                              <button 
                                                onClick={() => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newIndividuals = (new1095A[idx].coveredIndividuals || []).filter((_, i) => i !== pIdx);
                                                  new1095A[idx] = { ...new1095A[idx], coveredIndividuals: newIndividuals };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors"
                                              >
                                                <X size={12} />
                                              </button>
                                            </td>
                                          )}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>

                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <p className="text-[10px] uppercase font-bold text-emerald-500/60">Part 3: Coverage Information</p>
                                  {isEditingProfile && (
                                    <button 
                                      onClick={() => {
                                        const new1095A = [...(editData!.healthInsurance1095A || [])];
                                        const currentMonthlyData = new1095A[idx].monthlyData || [];
                                        new1095A[idx] = { 
                                          ...new1095A[idx], 
                                          monthlyData: [...currentMonthlyData, { month: 'New Month', enrollmentPremiums: 0, slcspPremium: 0, advancePayment: 0 }] 
                                        };
                                        setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                      }}
                                      className="text-[10px] bg-emerald-500/10 text-emerald-500 px-2 py-1 rounded hover:bg-emerald-500/20 transition-all flex items-center gap-1"
                                    >
                                      <Plus size={10} /> Add Month
                                    </button>
                                  )}
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-[10px] text-left border-collapse">
                                    <thead>
                                      <tr className="border-b border-white/10 text-gray-500">
                                        <th className="py-2 font-medium">Month</th>
                                        <th className="py-2 font-medium">Enrollment Premium (A)</th>
                                        <th className="py-2 font-medium">SLCSP Premium (B)</th>
                                        <th className="py-2 font-medium">Advance Payment (C)</th>
                                        {isEditingProfile && <th className="py-2 font-medium w-8"></th>}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {(isEditingProfile ? (editData?.healthInsurance1095A?.[idx]?.monthlyData || []) : (form.monthlyData || [])).map((m, mIdx) => (
                                        <tr key={mIdx} className="hover:bg-white/5 transition-colors">
                                          <td className="py-2 font-bold text-gray-300">
                                            {isEditingProfile ? (
                                              <input 
                                                type="text"
                                                value={m.month || ''}
                                                onChange={(e) => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newMonthlyData = [...(new1095A[idx].monthlyData || [])];
                                                  newMonthlyData[mIdx] = { ...m, month: e.target.value };
                                                  new1095A[idx] = { ...new1095A[idx], monthlyData: newMonthlyData };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="bg-transparent text-[10px] font-bold text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-full"
                                              />
                                            ) : m.month}
                                          </td>
                                          <td className="py-2">
                                            <div className="flex items-center justify-between gap-2">
                                              {isEditingProfile ? (
                                                <input 
                                                  type="number"
                                                  value={m.enrollmentPremiums || 0}
                                                  onChange={(e) => {
                                                    const val = parseFloat(e.target.value) || 0;
                                                    const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                    const newMonthlyData = [...(new1095A[idx].monthlyData || [])];
                                                    newMonthlyData[mIdx] = { ...m, enrollmentPremiums: val };
                                                    new1095A[idx] = { ...new1095A[idx], monthlyData: newMonthlyData };
                                                    setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                  }}
                                                  className="bg-transparent text-[10px] font-medium text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-20"
                                                />
                                              ) : (
                                                <>
                                                  <span>${m.enrollmentPremiums?.toLocaleString()}</span>
                                                  <CopyButton text={m.enrollmentPremiums?.toString()} fieldId={`1095a-${idx}-${m.month}-p`} />
                                                </>
                                              )}
                                            </div>
                                          </td>
                                          <td className="py-2">
                                            <div className="flex items-center justify-between gap-2">
                                              {isEditingProfile ? (
                                                <input 
                                                  type="number"
                                                  value={m.slcspPremium || 0}
                                                  onChange={(e) => {
                                                    const val = parseFloat(e.target.value) || 0;
                                                    const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                    const newMonthlyData = [...(new1095A[idx].monthlyData || [])];
                                                    newMonthlyData[mIdx] = { ...m, slcspPremium: val };
                                                    new1095A[idx] = { ...new1095A[idx], monthlyData: newMonthlyData };
                                                    setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                  }}
                                                  className="bg-transparent text-[10px] font-medium text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-20"
                                                />
                                              ) : (
                                                <>
                                                  <span>${m.slcspPremium?.toLocaleString()}</span>
                                                  <CopyButton text={m.slcspPremium?.toString()} fieldId={`1095a-${idx}-${m.month}-s`} />
                                                </>
                                              )}
                                            </div>
                                          </td>
                                          <td className="py-2">
                                            <div className="flex items-center justify-between gap-2">
                                              {isEditingProfile ? (
                                                <input 
                                                  type="number"
                                                  value={m.advancePayment || 0}
                                                  onChange={(e) => {
                                                    const val = parseFloat(e.target.value) || 0;
                                                    const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                    const newMonthlyData = [...(new1095A[idx].monthlyData || [])];
                                                    newMonthlyData[mIdx] = { ...m, advancePayment: val };
                                                    new1095A[idx] = { ...new1095A[idx], monthlyData: newMonthlyData };
                                                    setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                  }}
                                                  className="bg-transparent text-[10px] font-medium text-yellow-500 outline-none border-b border-yellow-500/30 focus:border-yellow-500 w-20"
                                                />
                                              ) : (
                                                <>
                                                  <span>${m.advancePayment?.toLocaleString()}</span>
                                                  <CopyButton text={m.advancePayment?.toString()} fieldId={`1095a-${idx}-${m.month}-a`} />
                                                </>
                                              )}
                                            </div>
                                          </td>
                                          {isEditingProfile && (
                                            <td className="py-2">
                                              <button 
                                                onClick={() => {
                                                  const new1095A = [...(editData!.healthInsurance1095A || [])];
                                                  const newMonthlyData = (new1095A[idx].monthlyData || []).filter((_, i) => i !== mIdx);
                                                  new1095A[idx] = { ...new1095A[idx], monthlyData: newMonthlyData };
                                                  setEditData({ ...editData!, healthInsurance1095A: new1095A });
                                                }}
                                                className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors"
                                              >
                                                <X size={12} />
                                              </button>
                                            </td>
                                          )}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-gray-600 italic">No 1095-A data found</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Transaction Log Section */}
                <div className="glass-panel rounded-2xl shadow-sm overflow-hidden gold-border-glow">
                  <div className="p-4 bg-white/5 border-b border-white/10 flex items-center gap-2">
                    <AppLogo size={16} />
                    <h3 className="text-sm font-bold text-yellow-500">Transaction Log</h3>
                  </div>
                  <div className="p-4 max-h-64 overflow-y-auto custom-scrollbar">
                    {logs.length ? (
                      <div className="divide-y divide-white/5">
                        {logs.map((log, idx) => (
                          <div 
                            key={log.id} 
                            className={cn(
                              "flex items-start justify-between p-3 text-[11px] transition-colors",
                              idx % 2 === 0 ? "bg-white/[0.02]" : "bg-transparent"
                            )}
                          >
                            <div className="flex gap-3">
                              <div className="mt-0.5 shrink-0">
                                {getLogIcon(log.action)}
                              </div>
                              <div className="flex flex-col gap-0.5">
                                <span className="font-bold text-gray-200 uppercase tracking-tight">{log.action}</span>
                                <span className="text-gray-500 leading-relaxed">{log.details}</span>
                              </div>
                            </div>
                            <div className="text-right shrink-0 ml-4">
                              <span className="text-gray-600 font-mono block">
                                {new Date(log.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                              </span>
                              <span className="text-gray-700 font-mono block text-[9px]">
                                {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-gray-600 italic p-4 text-center">No activity recorded</p>
                    )}
                  </div>
                </div>

                {/* Auto-fill Guide */}
                <div className="bg-gradient-to-br from-gray-900 to-black text-white rounded-2xl p-6 shadow-xl border border-yellow-500/20">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 bg-yellow-500/10 rounded-xl flex items-center justify-center border border-yellow-500/20">
                      <AppLogo size={20} />
                    </div>
                    <div>
                      <h3 className="font-bold text-yellow-500">How to Auto-fill</h3>
                      <p className="text-xs text-gray-400">Follow these steps to transfer data</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      { step: 1, text: "Open your tax filing website in a new tab." },
                      { step: 2, text: "Click the copy icon next to any field in this dashboard." },
                      { step: 3, text: "Paste (Ctrl+V) directly into the tax site's form." }
                    ].map(s => (
                      <div key={s.step} className="flex gap-3 items-start">
                        <span className="text-2xl font-serif italic text-yellow-500/30">0{s.step}</span>
                        <p className="text-xs leading-relaxed text-gray-300">{s.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Footer */}
      <footer className="p-6 border-t border-white/10 text-center">
        <p className="text-xs text-gray-500">
          Built with Gemini AI. Your data is processed locally and stored in your private session.
        </p>
      </footer>
    </div>
  );
}
