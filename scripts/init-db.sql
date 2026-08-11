-- ============================================================
-- AI 语音唤醒测试系统 数据库初始化脚本（MySQL 版）
-- 执行：npm run init-db
-- ============================================================

CREATE DATABASE IF NOT EXISTS VoiceWakeupTest CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE VoiceWakeupTest;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS upload_record;
DROP TABLE IF EXISTS upload_target;
DROP TABLE IF EXISTS test_case_summary;
DROP TABLE IF EXISTS compare_detail;
DROP TABLE IF EXISTS test_record;
DROP TABLE IF EXISTS test_case;
DROP TABLE IF EXISTS device;
DROP TABLE IF EXISTS voice;
DROP TABLE IF EXISTS protocol_command;
DROP TABLE IF EXISTS protocol;
SET FOREIGN_KEY_CHECKS = 1;

-- 协议版本
CREATE TABLE protocol (
    protocol_id     INT AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(100) NOT NULL,
    version         VARCHAR(50) NOT NULL,
    effective_date  DATE NULL,
    doc_source      VARCHAR(255) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_protocol_version (name, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 指令规则（配置化，rule_json 供比对引擎加载）
CREATE TABLE protocol_command (
    command_id      INT AUTO_INCREMENT PRIMARY KEY,
    protocol_id     INT NOT NULL,
    cmd_code        VARCHAR(64) NOT NULL,
    feature_name    VARCHAR(100) NOT NULL,
    feature_id      VARCHAR(100) NULL,
    action_name     VARCHAR(100) NULL,
    cmd_field       VARCHAR(20) NOT NULL,
    property_val    VARCHAR(20) NULL,
    function_val    VARCHAR(20) NULL,
    data_len        INT NULL,
    expected_frame  LONGTEXT NULL,
    checksum_type   VARCHAR(20) NOT NULL DEFAULT 'CRC16',
    rule_json       LONGTEXT NOT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_protocol_cmd (protocol_id, cmd_code),
    CONSTRAINT fk_pc_protocol FOREIGN KEY (protocol_id) REFERENCES protocol (protocol_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 音色配置
CREATE TABLE voice (
    voice_id    INT AUTO_INCREMENT PRIMARY KEY,
    voice_name  VARCHAR(100) NOT NULL,
    engine      VARCHAR(50) NOT NULL DEFAULT 'LOCAL_TTS',
    params_json LONGTEXT NULL,
    active      TINYINT(1) NOT NULL DEFAULT 1,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_voice_name (voice_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 唤醒/控制语料（离线语料词条，按意图/功能/动作展开为单条短语）
CREATE TABLE corpus_entry (
    corpus_id       INT AUTO_INCREMENT PRIMARY KEY,
    seq_no          INT NULL,
    intent          VARCHAR(100) NULL,
    function_name   VARCHAR(100) NULL,
    action_name     VARCHAR(100) NULL,
    phrase          VARCHAR(500) NOT NULL,
    seat_supported  VARCHAR(20) NULL,
    reply_sound     VARCHAR(255) NULL,
    remark          TEXT NULL,
    source_file     VARCHAR(255) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_corpus_intent (intent),
    KEY ix_corpus_function (function_name),
    KEY ix_corpus_phrase (phrase(191))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- 设备 / 执行器（api_key_hash 存 SHA-256，不存明文）
CREATE TABLE device (
    device_id     INT AUTO_INCREMENT PRIMARY KEY,
    device_name   VARCHAR(100) NOT NULL,
    api_key_hash  CHAR(64) NOT NULL,
    active        TINYINT(1) NOT NULL DEFAULT 1,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 测试用例（协议 × 音色，目标 5 次）
CREATE TABLE test_case (
    case_id         INT AUTO_INCREMENT PRIMARY KEY,
    command_id      INT NOT NULL,
    voice_id        INT NOT NULL,
    device_id       INT NULL,
    target_times    INT NOT NULL DEFAULT 5,
    done_times      INT NOT NULL DEFAULT 0,
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    assignee_device INT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_case (command_id, voice_id),
    CONSTRAINT fk_tc_command FOREIGN KEY (command_id) REFERENCES protocol_command (command_id),
    CONSTRAINT fk_tc_voice FOREIGN KEY (voice_id) REFERENCES voice (voice_id),
    CONSTRAINT fk_tc_device FOREIGN KEY (device_id) REFERENCES device (device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 单次测试记录（幂等：request_id 唯一 + case/attempt 唯一）
CREATE TABLE test_record (
    record_id       INT AUTO_INCREMENT PRIMARY KEY,
    request_id      CHAR(36) NOT NULL,
    case_id         INT NOT NULL,
    attempt_no      INT NOT NULL,
    device_id       INT NOT NULL,
    tester          VARCHAR(50) NULL,
    wake_result     VARCHAR(20) NOT NULL,
    dispatch_json   LONGTEXT NULL,
    device_frame    LONGTEXT NULL,
    compare_result  VARCHAR(10) NULL,
    raw_log         LONGTEXT NULL,
    wake_time_ms    INT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_request (request_id),
    UNIQUE KEY uq_case_attempt (case_id, attempt_no),
    CONSTRAINT fk_tr_case FOREIGN KEY (case_id) REFERENCES test_case (case_id),
    CONSTRAINT fk_tr_device FOREIGN KEY (device_id) REFERENCES device (device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX ix_record_time ON test_record (created_at);

-- 比对明细
CREATE TABLE compare_detail (
    detail_id   INT AUTO_INCREMENT PRIMARY KEY,
    record_id   INT NOT NULL,
    field_path  VARCHAR(200) NOT NULL,
    expected    VARCHAR(500) NULL,
    actual      VARCHAR(500) NULL,
    status      VARCHAR(10) NOT NULL,
    message     VARCHAR(500) NULL,
    CONSTRAINT fk_cd_record FOREIGN KEY (record_id) REFERENCES test_record (record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 用例汇总
CREATE TABLE test_case_summary (
    case_id             INT PRIMARY KEY,
    total               INT NOT NULL,
    success_count       INT NOT NULL,
    avg_wake_time_ms    DECIMAL(10,2) NULL,
    compare_pass_count  INT NOT NULL,
    completed_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_tcs_case FOREIGN KEY (case_id) REFERENCES test_case (case_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- H5 平台配置（凭据加密存储）
CREATE TABLE upload_target (
    target_id             INT AUTO_INCREMENT PRIMARY KEY,
    name                  VARCHAR(100) NOT NULL,
    url                   VARCHAR(500) NOT NULL,
    auth_config_encrypted LONGTEXT NULL,
    field_mapping         LONGTEXT NULL,
    enabled               TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- H5 上传日志
CREATE TABLE upload_record (
    upload_id       INT AUTO_INCREMENT PRIMARY KEY,
    record_id       INT NOT NULL,
    target          VARCHAR(100) NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    response        LONGTEXT NULL,
    retry_count     INT NOT NULL DEFAULT 0,
    next_retry_at   DATETIME NULL,
    uploaded_at     DATETIME NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_upload_retry (status, next_retry_at),
    CONSTRAINT fk_ur_record FOREIGN KEY (record_id) REFERENCES test_record (record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ 种子数据 ============

INSERT INTO protocol (name, version, effective_date, doc_source)
VALUES ('Combo 通信协议', 'v1.0', '2024-08-05', 'Combo通信协议模版.xlsx');

INSERT INTO voice (voice_name, engine, params_json, active) VALUES
('标准女声', 'LOCAL_TTS', '{"voiceId":"female-01"}', 1),
('标准男声', 'LOCAL_TTS', '{"voiceId":"male-01"}', 1);

-- 设备 API Key 明文仅用于本地联调：SOFA-01 / SOFA-02
INSERT INTO device (device_name, api_key_hash, active) VALUES
('SOFA-01', SHA2('dev-key-sofa-01', 256), 1),
('SOFA-02', SHA2('dev-key-sofa-02', 256), 1);

-- H5 平台占位（enabled=0，待对接文档）
INSERT INTO upload_target (name, url, enabled) VALUES
('H5 平台', 'https://example.com/api/upload', 0);
