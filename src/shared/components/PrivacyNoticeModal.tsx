import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { Modal } from './Modal';

interface PrivacyNoticeModalProps {
  open: boolean;
  onClose: () => void;
}

export const PrivacyNoticeModal: React.FC<PrivacyNoticeModalProps> = ({ open, onClose }) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Privacidade e Proteção de Dados (LGPD)"
      subtitle="Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue"
      titleId="privacy-notice-modal-title"
      closeLabel="Fechar aviso de privacidade"
      maxWidthClass="max-w-lg"
      closeOnBackdropClick
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-anglo-navy px-5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Entendi
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <p>
            O <strong>Anglo ChromeControl</strong> é de uso exclusivo da equipe de TI para
            gestão patrimonial de Chromebooks e carregadores escolares, seguindo a Lei Geral de
            Proteção de Dados (Lei nº 13.709/2018 — LGPD), com proteção reforçada a dados de
            estudantes menores de idade.
          </p>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">1. Finalidade e minimização</h3>
          <p>
            Coletamos apenas os dados estritamente necessários para identificar a guarda do
            equipamento escolar: nome do titular, RA, turma/setor, foto de conferência e assinatura
            do termo. CPF e endereço residencial <strong>não</strong> são armazenados no banco de
            dados.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">2. Armazenamento e acesso</h3>
          <p>
            Fotos e assinaturas são guardadas em armazenamento privado sem links públicos,
            acessíveis apenas por membros ativos autenticados via URLs temporárias de 60 segundos.
            Todas as alterações geram registro imutável de auditoria no servidor.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">3. Retenção e direitos do titular</h3>
          <p>
            Após a devolução do equipamento, as mídias vinculadas possuem prazo de retenção de{' '}
            <strong>180 dias</strong> para eventual revisão técnica e conferência contratual,
            sendo passíveis de expurgo definitivo. O titular ou responsável legal pode solicitar a
            exportação (portabilidade) ou anonimização de vínculos encerrados junto à secretaria ou
            ao setor de TI da unidade.
          </p>
        </section>
      </div>
    </Modal>
  );
};
