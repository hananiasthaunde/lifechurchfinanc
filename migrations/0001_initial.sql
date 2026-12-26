-- Inicialização de uma base vazia. Verificar o schema existente antes de aplicar.
CREATE TABLE churches (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  balance_cents INTEGER NOT NULL DEFAULT 0 CONSTRAINT saldo_insuficiente CHECK(balance_cents BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL REFERENCES churches(id),
  name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','pastor','tesoureiro','membro')),
  is_approved INTEGER NOT NULL DEFAULT 0 CHECK(is_approved IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(church_id,id)
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE celulas (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL REFERENCES churches(id),
  nome TEXT NOT NULL, lider TEXT NOT NULL, dia_encontro TEXT NOT NULL,
  horario TEXT NOT NULL, endereco TEXT NOT NULL,
  UNIQUE(church_id,id), UNIQUE(church_id,nome)
) STRICT;

CREATE TABLE members (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL REFERENCES churches(id),
  user_id TEXT, name TEXT NOT NULL, email TEXT COLLATE NOCASE, phone TEXT, city TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), celula_id TEXT,
  FOREIGN KEY(church_id,user_id) REFERENCES users(church_id,id),
  FOREIGN KEY(church_id,celula_id) REFERENCES celulas(church_id,id),
  UNIQUE(church_id,email), UNIQUE(church_id,id), UNIQUE(user_id)
) STRICT;

CREATE TABLE categories (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL REFERENCES churches(id),
  name TEXT NOT NULL COLLATE NOCASE, type TEXT NOT NULL CHECK(type IN ('entrada','saida')),
  UNIQUE(church_id,name,type), UNIQUE(church_id,id,type), UNIQUE(church_id,id)
) STRICT;

CREATE TABLE service_reports (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL, user_id TEXT NOT NULL,
  service_date TEXT NOT NULL, theme TEXT NOT NULL, comments TEXT,
  category_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'entrada' CHECK(type='entrada'),
  adults_members INTEGER NOT NULL DEFAULT 0, adults_visitors INTEGER NOT NULL DEFAULT 0,
  children_members INTEGER NOT NULL DEFAULT 0, children_visitors INTEGER NOT NULL DEFAULT 0,
  adult_saved INTEGER NOT NULL DEFAULT 0, child_saved INTEGER NOT NULL DEFAULT 0,
  offering_cents INTEGER NOT NULL CHECK(offering_cents>=0),
  special_offering_cents INTEGER NOT NULL CHECK(special_offering_cents>=0),
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0 AND amount_cents>=offering_cents+special_offering_cents),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(church_id,user_id) REFERENCES users(church_id,id),
  FOREIGN KEY(church_id,category_id,type) REFERENCES categories(church_id,id,type),
  UNIQUE(church_id,id)
) STRICT;
CREATE INDEX reports_date ON service_reports(church_id,service_date);

CREATE TABLE tithes (
  id INTEGER PRIMARY KEY, church_id TEXT NOT NULL, report_id TEXT NOT NULL,
  tither_name TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
  FOREIGN KEY(church_id,report_id) REFERENCES service_reports(church_id,id) ON DELETE CASCADE
) STRICT;
CREATE INDEX tithes_report ON tithes(church_id,report_id);

CREATE TABLE expenses (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL, user_id TEXT NOT NULL,
  category_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'saida' CHECK(type='saida'),
  transaction_date TEXT NOT NULL, description TEXT NOT NULL CHECK(json_valid(description)),
  paid_to TEXT NOT NULL, received_by TEXT NOT NULL, comments TEXT,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(church_id,user_id) REFERENCES users(church_id,id),
  FOREIGN KEY(church_id,category_id,type) REFERENCES categories(church_id,id,type)
) STRICT;
CREATE INDEX expenses_date ON expenses(church_id,transaction_date);

-- O CHECK de saldo protege também edições e eliminações concorrentes.
CREATE TRIGGER service_reports_insert AFTER INSERT ON service_reports
BEGIN
  UPDATE churches SET balance_cents=balance_cents+(NEW.amount_cents)
  WHERE id=NEW.church_id;
END;
CREATE TRIGGER service_reports_update AFTER UPDATE ON service_reports
BEGIN
  UPDATE churches SET balance_cents=balance_cents+(NEW.amount_cents-OLD.amount_cents)
  WHERE id=NEW.church_id;
END;
CREATE TRIGGER service_reports_delete AFTER DELETE ON service_reports
BEGIN
  UPDATE churches SET balance_cents=balance_cents+(-OLD.amount_cents)
  WHERE id=OLD.church_id;
END;
CREATE TRIGGER expenses_insert AFTER INSERT ON expenses
BEGIN
  UPDATE churches SET balance_cents=balance_cents-(NEW.amount_cents)
  WHERE id=NEW.church_id;
END;
CREATE TRIGGER expenses_update AFTER UPDATE ON expenses
BEGIN
  UPDATE churches SET balance_cents=balance_cents-(NEW.amount_cents-OLD.amount_cents)
  WHERE id=NEW.church_id;
END;
CREATE TRIGGER expenses_delete AFTER DELETE ON expenses
BEGIN
  UPDATE churches SET balance_cents=balance_cents-(-OLD.amount_cents)
  WHERE id=OLD.church_id;
END;

CREATE TABLE budgets (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL, category_id TEXT NOT NULL,
  year INTEGER NOT NULL CHECK(year BETWEEN 1900 AND 2199),
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0), notes TEXT,
  FOREIGN KEY(church_id,category_id) REFERENCES categories(church_id,id),
  UNIQUE(church_id,category_id,year)
) STRICT;

CREATE TABLE attendances (
  church_id TEXT NOT NULL, member_id TEXT NOT NULL, report_id TEXT NOT NULL,
  is_present INTEGER NOT NULL DEFAULT 1 CHECK(is_present IN (0,1)),
  PRIMARY KEY(church_id,report_id,member_id),
  FOREIGN KEY(church_id,report_id) REFERENCES service_reports(church_id,id) ON DELETE CASCADE,
  FOREIGN KEY(church_id,member_id) REFERENCES members(church_id,id)
) STRICT;

CREATE TABLE celula_relatorios (
  id TEXT PRIMARY KEY, church_id TEXT NOT NULL, celula_id TEXT NOT NULL,
  lider_id TEXT NOT NULL, mes_referencia TEXT NOT NULL, participacoes_membros_json TEXT,
  visitantes_json TEXT, candidatos_batismo_json TEXT, eventos_celula_json TEXT,
  data_criacao TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(church_id,celula_id) REFERENCES celulas(church_id,id),
  FOREIGN KEY(church_id,lider_id) REFERENCES users(church_id,id),
  UNIQUE(church_id,celula_id,mes_referencia)
) STRICT;

CREATE TABLE registo_atividades (
  id INTEGER PRIMARY KEY, church_id TEXT, user_id TEXT,
  action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT,
  celula_id TEXT, data_registo TEXT, participacoes_json TEXT, visitantes_json TEXT,
  candidatos_json TEXT, eventos_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(church_id,celula_id) REFERENCES celulas(church_id,id),
  FOREIGN KEY(church_id,user_id) REFERENCES users(church_id,id)
) STRICT;
CREATE INDEX activities_church ON registo_atividades(church_id,id);
CREATE INDEX login_attempts ON registo_atividades(action,entity_id,created_at);
