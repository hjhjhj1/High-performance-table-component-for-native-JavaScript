/**
 * 高性能表格组件
 * 功能：
 * - 虚拟滚动：仅渲染可视区域 + 上下缓冲区
 * - 动态列定义
 * - fetch模拟分页加载
 * - 无限滚动（触底自动加载下一批）
 * - 行选择：单选、多选（Shift连续选择、Ctrl点选）
 * - 列宽拖拽调整
 * - FPS计数器
 * - 模拟数据生成函数
 */

class HighPerformanceTable {
    constructor(options = {}) {
        this.options = {
            container: options.container || 'table-wrapper',
            initialRowHeight: options.initialRowHeight || 44,
            bufferSize: options.bufferSize || 10,
            pageSize: options.pageSize || 1000,
            columns: options.columns || this.getDefaultColumns(),
            selectionMode: options.selectionMode || 'multiple'
        };

        this.data = [];
        this.selectedRows = new Set();
        this.selectionMode = this.options.selectionMode;
        this.lastSelectedIndex = -1;
        this.columns = [...this.options.columns];
        this.columnWidths = {};
        this.isLoading = false;
        this.hasMoreData = true;
        this.currentPage = 0;
        this.totalRows = 0;
        this.renderTime = 0;

        this.rowHeight = this.options.initialRowHeight;
        this.bufferSize = this.options.bufferSize;
        this.pageSize = this.options.pageSize;

        this.startIndex = 0;
        this.endIndex = 0;
        this.visibleCount = 0;
        this.scrollTop = 0;

        this.fps = 60;
        this.lastFrameTime = performance.now();
        this.frameCount = 0;

        this.elements = {};
        this.resizeObserver = null;

        this.init();
    }

    getDefaultColumns() {
        return [
            { key: 'id', label: 'ID', width: 80, type: 'number' },
            { key: 'name', label: '姓名', width: 120, type: 'string' },
            { key: 'email', label: '邮箱', width: 200, type: 'string' },
            { key: 'age', label: '年龄', width: 80, type: 'number' },
            { key: 'department', label: '部门', width: 150, type: 'string' },
            { key: 'salary', label: '薪资', width: 120, type: 'number' },
            { key: 'joinDate', label: '入职日期', width: 120, type: 'date' },
            { key: 'status', label: '状态', width: 100, type: 'string' }
        ];
    }

    init() {
        this.selectElements();
        this.initColumnWidths();
        this.bindEvents();
        this.startFPSCounter();
        this.renderHeader();
        this.adjustTableHeight();
    }

    selectElements() {
        this.elements = {
            wrapper: document.getElementById(this.options.container),
            headerRow: document.getElementById('header-row'),
            bodyContainer: document.getElementById('table-body-container'),
            virtualScroller: document.getElementById('virtual-scroller'),
            spacer: document.getElementById('spacer'),
            tableBody: document.getElementById('table-body'),
            bodyTable: document.getElementById('body-table'),
            loadingIndicator: document.getElementById('loading-indicator'),
            fpsCounter: document.getElementById('fps-counter'),
            totalRows: document.getElementById('total-rows'),
            selectedRows: document.getElementById('selected-rows'),
            renderTime: document.getElementById('render-time'),
            selectionMode: document.getElementById('selection-mode'),
            clearSelectionBtn: document.getElementById('clear-selection-btn'),
            generateBtn: document.getElementById('generate-btn'),
            dataCount: document.getElementById('data-count')
        };
    }

    initColumnWidths() {
        this.columns.forEach(col => {
            this.columnWidths[col.key] = col.width;
        });
    }

    bindEvents() {
        // 滚动事件
        this.elements.virtualScroller.addEventListener('scroll', this.handleScroll.bind(this));

        // 窗口大小变化
        this.resizeObserver = new ResizeObserver(this.handleResize.bind(this));
        this.resizeObserver.observe(this.elements.bodyContainer);

        // 行选择
        this.elements.tableBody.addEventListener('click', this.handleRowClick.bind(this));

        // 列宽拖拽
        this.elements.headerRow.addEventListener('mousedown', this.handleColumnResizeStart.bind(this));

        // 选择模式切换
        this.elements.selectionMode.addEventListener('change', (e) => {
            this.selectionMode = e.target.value;
            this.clearSelection();
        });

        // 清除选择
        this.elements.clearSelectionBtn.addEventListener('click', () => {
            this.clearSelection();
        });

        // 生成数据
        this.elements.generateBtn.addEventListener('click', () => {
            const count = parseInt(this.elements.dataCount.value) || 1000000;
            this.generateData(count);
        });
    }

    startFPSCounter() {
        const updateFPS = () => {
            this.frameCount++;
            const now = performance.now();
            const delta = now - this.lastFrameTime;

            if (delta >= 1000) {
                this.fps = Math.round((this.frameCount * 1000) / delta);
                this.elements.fpsCounter.textContent = this.fps;
                this.elements.fpsCounter.className = this.fps < 30 ? 'stat-value low' : 'stat-value';
                this.frameCount = 0;
                this.lastFrameTime = now;
            }

            requestAnimationFrame(updateFPS);
        };

        requestAnimationFrame(updateFPS);
    }

    renderHeader() {
        this.elements.headerRow.innerHTML = '';
        const tr = document.createElement('tr');

        this.columns.forEach(col => {
            const th = document.createElement('th');
            th.textContent = col.label;
            th.style.width = this.columnWidths[col.key] + 'px';
            th.style.minWidth = this.columnWidths[col.key] + 'px';
            th.dataset.key = col.key;

            // 添加拖拽手柄
            const handle = document.createElement('div');
            handle.className = 'resize-handle';
            handle.dataset.key = col.key;
            th.appendChild(handle);

            tr.appendChild(th);
        });

        this.elements.headerRow.appendChild(tr);
        this.updateBodyTableColumnWidths();
    }

    updateBodyTableColumnWidths() {
        // 确保表格列宽与表头一致
        const colgroup = document.createElement('colgroup');
        this.columns.forEach(col => {
            const colElement = document.createElement('col');
            colElement.style.width = this.columnWidths[col.key] + 'px';
            colElement.style.minWidth = this.columnWidths[col.key] + 'px';
            colgroup.appendChild(colElement);
        });

        // 替换或添加colgroup
        const existingColgroup = this.elements.bodyTable.querySelector('colgroup');
        if (existingColgroup) {
            this.elements.bodyTable.replaceChild(colgroup, existingColgroup);
        } else {
            this.elements.bodyTable.insertBefore(colgroup, this.elements.tableBody);
        }

        // 同步表头colgroup
        const headerTable = this.elements.headerRow.closest('table');
        const headerColgroup = document.createElement('colgroup');
        this.columns.forEach(col => {
            const colElement = document.createElement('col');
            colElement.style.width = this.columnWidths[col.key] + 'px';
            colElement.style.minWidth = this.columnWidths[col.key] + 'px';
            headerColgroup.appendChild(colElement);
        });

        const existingHeaderColgroup = headerTable.querySelector('colgroup');
        if (existingHeaderColgroup) {
            headerTable.replaceChild(headerColgroup, existingHeaderColgroup);
        } else {
            headerTable.insertBefore(headerColgroup, this.elements.headerRow);
        }
    }

    handleColumnResizeStart(e) {
        const handle = e.target.closest('.resize-handle');
        if (!handle) return;

        e.preventDefault();
        e.stopPropagation();

        const key = handle.dataset.key;
        handle.classList.add('active');

        const startX = e.clientX;
        const startWidth = this.columnWidths[key];
        const minWidth = 50;

        const handleMouseMove = (moveEvent) => {
            const deltaX = moveEvent.clientX - startX;
            const newWidth = Math.max(minWidth, startWidth + deltaX);
            this.columnWidths[key] = newWidth;

            // 更新DOM
            const headerTh = this.elements.headerRow.querySelector(`th[data-key="${key}"]`);
            if (headerTh) {
                headerTh.style.width = newWidth + 'px';
                headerTh.style.minWidth = newWidth + 'px';
            }

            this.updateBodyTableColumnWidths();
            this.updateRowWidths();
        };

        const handleMouseUp = () => {
            handle.classList.remove('active');
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }

    updateRowWidths() {
        const rows = this.elements.tableBody.querySelectorAll('tr');
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            cells.forEach((cell, index) => {
                const col = this.columns[index];
                if (col) {
                    cell.style.width = this.columnWidths[col.key] + 'px';
                    cell.style.minWidth = this.columnWidths[col.key] + 'px';
                }
            });
        });
    }

    handleScroll(e) {
        const scroller = this.elements.virtualScroller;
        this.scrollTop = scroller.scrollTop;
        this.renderVisibleRows();

        // 检查是否接近底部，触发无限滚动
        const scrollHeight = scroller.scrollHeight;
        const clientHeight = scroller.clientHeight;
        const scrollTop = scroller.scrollTop;

        if (scrollTop + clientHeight >= scrollHeight - 100 && !this.isLoading && this.hasMoreData) {
            this.loadMoreData();
        }
    }

    handleResize() {
        this.adjustTableHeight();
        this.renderVisibleRows();
    }

    adjustTableHeight() {
        const containerHeight = this.elements.bodyContainer.clientHeight;
        this.visibleCount = Math.ceil(containerHeight / this.rowHeight);
    }

    calculateVisibleRange() {
        const scroller = this.elements.virtualScroller;
        const containerHeight = scroller.clientHeight;

        // 计算可见行的起始和结束索引
        let startIndex = Math.floor(this.scrollTop / this.rowHeight);
        let endIndex = startIndex + this.visibleCount + 1;

        // 添加缓冲区
        startIndex = Math.max(0, startIndex - this.bufferSize);
        endIndex = Math.min(this.data.length, endIndex + this.bufferSize);

        return { startIndex, endIndex };
    }

    renderVisibleRows() {
        const startTime = performance.now();
        const { startIndex, endIndex } = this.calculateVisibleRange();

        // 如果可见范围没有变化，不需要重新渲染
        if (startIndex === this.startIndex && endIndex === this.endIndex) {
            return;
        }

        this.startIndex = startIndex;
        this.endIndex = endIndex;

        // 更新spacer高度，确保滚动条正确
        const totalHeight = this.data.length * this.rowHeight;
        this.elements.spacer.style.height = totalHeight + 'px';

        // 计算偏移量，让表格正确定位
        const offsetY = startIndex * this.rowHeight;
        this.elements.bodyTable.style.transform = `translateY(${offsetY}px)`;

        // 渲染可见行
        const fragment = document.createDocumentFragment();

        for (let i = startIndex; i < endIndex; i++) {
            const rowData = this.data[i];
            if (!rowData) continue;

            const tr = document.createElement('tr');
            tr.dataset.index = i;
            tr.dataset.id = rowData.id;

            // 应用选中样式
            if (this.selectedRows.has(rowData.id)) {
                tr.classList.add('selected');
            }

            this.columns.forEach(col => {
                const td = document.createElement('td');
                td.style.width = this.columnWidths[col.key] + 'px';
                td.style.minWidth = this.columnWidths[col.key] + 'px';

                // 格式化数据
                let value = rowData[col.key];
                if (col.type === 'number') {
                    if (col.key === 'salary') {
                        value = '¥' + value.toLocaleString();
                    }
                } else if (col.type === 'date') {
                    value = this.formatDate(value);
                } else if (col.key === 'status') {
                    td.classList.add(`status-${value.toLowerCase()}`);
                }

                td.textContent = value;
                tr.appendChild(td);
            });

            fragment.appendChild(tr);
        }

        // 清空并添加新内容
        this.elements.tableBody.innerHTML = '';
        this.elements.tableBody.appendChild(fragment);

        this.renderTime = Math.round(performance.now() - startTime);
        this.elements.renderTime.textContent = this.renderTime + 'ms';
    }

    formatDate(dateValue) {
        if (!dateValue) return '';
        
        const date = new Date(dateValue);
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    handleRowClick(e) {
        const row = e.target.closest('tr');
        if (!row) return;

        const index = parseInt(row.dataset.index);
        const id = row.dataset.id;

        if (this.selectionMode === 'single') {
            // 单选模式
            this.clearSelection();
            this.selectedRows.add(id);
            row.classList.add('selected');
            this.lastSelectedIndex = index;
        } else {
            // 多选模式
            if (e.shiftKey && this.lastSelectedIndex !== -1) {
                // Shift + 点击：连续选择
                const start = Math.min(this.lastSelectedIndex, index);
                const end = Math.max(this.lastSelectedIndex, index);
                
                for (let i = start; i <= end; i++) {
                    if (this.data[i]) {
                        this.selectedRows.add(this.data[i].id);
                    }
                }
                
                // 更新DOM中的选中状态
                this.updateSelectedRowsDOM();
            } else if (e.ctrlKey || e.metaKey) {
                // Ctrl/Cmd + 点击：切换选择
                if (this.selectedRows.has(id)) {
                    this.selectedRows.delete(id);
                    row.classList.remove('selected');
                } else {
                    this.selectedRows.add(id);
                    row.classList.add('selected');
                }
            } else {
                // 普通点击：清除其他选择，只选当前
                this.clearSelection();
                this.selectedRows.add(id);
                row.classList.add('selected');
            }
            
            this.lastSelectedIndex = index;
        }

        this.updateSelectionStats();
    }

    updateSelectedRowsDOM() {
        // 重新渲染可见行以更新选中状态
        this.renderVisibleRows();
    }

    clearSelection() {
        this.selectedRows.clear();
        this.lastSelectedIndex = -1;
        this.updateSelectedRowsDOM();
        this.updateSelectionStats();
    }

    updateSelectionStats() {
        this.elements.selectedRows.textContent = this.selectedRows.size;
    }

    async loadMoreData() {
        if (this.isLoading || !this.hasMoreData) return;

        this.isLoading = true;
        this.elements.loadingIndicator.style.display = 'flex';

        try {
            // 模拟fetch请求加载数据
            const newData = await this.fetchData(this.currentPage, this.pageSize);
            
            if (newData.length > 0) {
                this.data = [...this.data, ...newData];
                this.currentPage++;
                this.totalRows = this.data.length;
                this.elements.totalRows.textContent = this.totalRows;

                // 更新spacer高度
                const totalHeight = this.data.length * this.rowHeight;
                this.elements.spacer.style.height = totalHeight + 'px';

                this.renderVisibleRows();
            } else {
                this.hasMoreData = false;
            }
        } catch (error) {
            console.error('加载数据失败:', error);
        } finally {
            this.isLoading = false;
            this.elements.loadingIndicator.style.display = 'none';
        }
    }

    async fetchData(page, pageSize) {
        // 模拟网络延迟
        await new Promise(resolve => setTimeout(resolve, 300));

        // 模拟从服务器获取数据
        // 实际项目中这里应该是真实的fetch请求
        // 例如: const response = await fetch(`/api/data?page=${page}&pageSize=${pageSize}`);
        //      return await response.json();

        // 这里我们返回空数组，因为数据应该通过generateData函数生成
        // 在实际应用中，这里会从服务器获取真实数据
        return [];
    }

    generateData(count) {
        const startTime = performance.now();
        const departments = ['技术部', '市场部', '销售部', '人事部', '财务部', '产品部', '运营部'];
        const statuses = ['Active', 'Inactive', 'Pending'];
        const firstNames = ['张', '李', '王', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '马', '胡', '朱', '郭', '何', '高', '林', '罗'];
        const lastNames = ['伟', '芳', '娜', '秀英', '敏', '静', '丽', '强', '磊', '洋', '艳', '勇', '军', '杰', '涛', '明', '超', '秀兰', '霞', '平'];

        const newData = [];
        const startId = this.data.length;

        for (let i = 0; i < count; i++) {
            const id = startId + i + 1;
            const firstName = firstNames[Math.floor(Math.random() * firstNames.length)];
            const lastName = lastNames[Math.floor(Math.random() * lastNames.length)];
            const name = firstName + lastName;
            const email = `${name.toLowerCase()}@company.com`;
            const age = Math.floor(Math.random() * 40) + 20;
            const department = departments[Math.floor(Math.random() * departments.length)];
            const salary = Math.floor(Math.random() * 50000) + 5000;
            const joinDate = new Date(
                2010 + Math.floor(Math.random() * 15),
                Math.floor(Math.random() * 12),
                Math.floor(Math.random() * 28) + 1
            ).toISOString();
            const status = statuses[Math.floor(Math.random() * statuses.length)];

            newData.push({
                id,
                name,
                email,
                age,
                department,
                salary,
                joinDate,
                status
            });
        }

        // 重置数据
        this.data = newData;
        this.currentPage = 0;
        this.hasMoreData = false; // 生成数据后不再需要无限加载
        this.totalRows = count;
        this.elements.totalRows.textContent = this.totalRows;

        // 重置滚动位置
        this.elements.virtualScroller.scrollTop = 0;
        this.scrollTop = 0;

        // 重新渲染
        this.renderVisibleRows();

        const endTime = performance.now();
        console.log(`生成 ${count} 条数据耗时: ${Math.round(endTime - startTime)}ms`);
    }

    destroy() {
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
        }
    }
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', () => {
    const startTime = performance.now();

    // 初始化表格组件
    const table = new HighPerformanceTable({
        container: 'table-wrapper',
        initialRowHeight: 44,
        bufferSize: 10,
        pageSize: 1000,
        selectionMode: 'multiple'
    });

    // 暴露全局变量以便测试
    window.highPerformanceTable = table;

    // 默认生成100万条数据
    table.generateData(1000000);

    const initTime = Math.round(performance.now() - startTime);
    console.log(`表格组件初始化耗时: ${initTime}ms`);
});

// 导出函数供外部调用
window.generateTableData = function(count) {
    if (window.highPerformanceTable) {
        window.highPerformanceTable.generateData(count || 1000000);
    }
};